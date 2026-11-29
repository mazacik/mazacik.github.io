import { Component, ElementRef, HostListener, OnDestroy, ViewChild, computed, effect, input, output } from '@angular/core';
import { GoogleFileUtils } from 'src/app/shared/utils/google-file.utils';
import { GalleryImage } from 'src/app/gallery/models/gallery-image.class';
import { ImageComponent } from 'src/app/shared/components/image/image.component';
import { GalleryUtils } from '../../../shared/utils/gallery.utils';
import { DialogService } from '../../../shared/services/dialog.service';
import { GallerySerializationService } from '../../services/gallery-serialization.service';
import { GalleryStateService } from '../../services/gallery-state.service';
import { GallerySortUtils } from '../../utils/gallery-sort.utils';
import { GalleryFeatures } from '../../constants/gallery-features';
import { ImageRankingConsistencyCheck, ImageRankingConsistencyUtils } from './image-ranking-consistency.utils';
import { ImageRankingRowComponent, RankedRowPlacement, RankedRowSubject } from './image-ranking-row.component';

@Component({
  selector: 'app-image-tournament',
  imports: [ImageComponent, ImageRankingRowComponent],
  templateUrl: './image-tournament.component.html',
  styleUrls: ['./image-tournament.component.scss']
})
export class ImageTournamentComponent implements OnDestroy {
  protected readonly galleryUtils = GalleryUtils;

  @ViewChild('comparisonContainer')
  private comparisonContainer?: ElementRef<HTMLElement>;

  @ViewChild(ImageRankingRowComponent)
  private rankingRow?: ImageRankingRowComponent;

  protected rowActiveImage: GalleryImage | null = null;
  protected rankedSubjects: RankedRowSubject[] = [];
  protected selectedPlacementIndex = 0;
  private desktopRowAvailable = window.innerWidth >= 1024;

  protected comparison: [GalleryImage, GalleryImage] = null;
  protected winnersRight: GalleryImage[] = [];
  protected losersRight: GalleryImage[] = [];
  protected winnersRightBoundaryIndex = -1;
  protected losersRightBoundaryIndex = -1;
  protected comparisonImagesReady: [boolean, boolean] = [false, false];
  protected mobileComparisonIndex: 0 | 1 = 0;
  private comparisonImageIds: [string, string] | null = null;
  private longPressTimer: number | null = null;
  private suppressNextClick: boolean = false;
  private consistencyCheck: ImageRankingConsistencyCheck | null = null;
  private consistencyWarningOpen: boolean = false;
  public consistencyChecksOnly = false;
  public readonly matchingImages = input<GalleryImage[] | null>(null);
  public readonly showInRanking = output<string>();
  private readonly matchingSubjectIds = computed(() => {
    const images = this.matchingImages();
    return images ? new Set(images.filter(GoogleFileUtils.isImage).map(image => GallerySortUtils.getSortSubjectId(image))) : null;
  });
  private readonly longPressDelayMs: number = 500;
  private readonly mobileComparisonMediaQuery: string = '(max-width: 799px) and (orientation: portrait)';

  constructor(
    private dialogService: DialogService,
    private serializationService: GallerySerializationService,
    protected stateService: GalleryStateService
  ) {
    effect(() => {
      this.stateService.imageSort.stateVersion();
      this.refreshComparisonRelations();
    });
  }

  ngOnDestroy(): void {
    this.clearLongPressTimer();
  }

  public get isRankedRowMode(): boolean {
    return !this.consistencyChecksOnly && GalleryFeatures.rankedColumnPlacement && this.desktopRowAvailable && !!this.stateService.settings?.useRankedRow;
  }

  public toggleConsistencyChecksOnly(): void {
    this.consistencyChecksOnly = !this.consistencyChecksOnly;
    this.clearConsistencyCheck();
    this.resetMobileComparisonPage();
    this.refreshComparisonRelations();
  }

  public setRankedRowMode(enabled: boolean): void {
    if (!GalleryFeatures.rankedColumnPlacement) return;
    this.stateService.settings.useRankedRow = enabled;
    this.serializationService.save();
    if (this.isRankedRowMode) this.clearConsistencyCheck();
    this.refreshComparisonRelations();
  }

  @HostListener('window:resize')
  protected onWindowResize(): void {
    const available = window.innerWidth >= 1024;
    if (available === this.desktopRowAvailable) return;
    this.desktopRowAvailable = available;
    if (this.isRankedRowMode) this.clearConsistencyCheck();
    this.refreshComparisonRelations();
  }

  protected placeInRankedRow(placement: RankedRowPlacement): void {
    if (!this.isRankedRowMode || !this.stateService.imageSort.placeActiveInsertion(placement.subjectId, placement.index)) return;
    this.clearConsistencyCheck();
    this.persistSortState();
    this.refreshComparisonRelations();
  }

  protected get sortStatus(): string {
    const ranked = this.stateService.imageSort.rankedImageIds.length;
    const total = ranked + this.stateService.imageSort.pendingCountIncludingActive;
    return `${ranked}/${total}`;
  }

  protected get rangeStartPlacementPercent(): number | null {
    if (this.isRankedRowMode) return this.rowActiveImage ? this.getInsertionPlacementPercent(this.selectedPlacementIndex) : null;
    return this.getInsertionPlacementPercent(this.stateService.imageSort.activeInsertion?.low);
  }

  protected get rangeEndPlacementPercent(): number | null {
    if (this.isRankedRowMode) return this.rangeStartPlacementPercent;
    return this.getInsertionPlacementPercent(this.stateService.imageSort.activeInsertion?.high);
  }

  protected get sortProgressPercent(): number {
    const ranked = this.stateService.imageSort.rankedImageIds.length;
    const total = ranked + this.stateService.imageSort.pendingCountIncludingActive;
    if (total <= 0) {
      return 0;
    }

    return Math.max(0, Math.min(100, (ranked / total) * 100));
  }

  protected get showPlacementRange(): boolean {
    return this.rangeStartPlacementPercent !== null && this.rangeEndPlacementPercent !== null;
  }

  protected get rangeEndOffsetPercent(): number {
    if (this.rangeStartPlacementPercent === null || this.rangeEndPlacementPercent === null) {
      return 0;
    }

    return Math.max(0, 100 - this.rangeEndPlacementPercent);
  }

  protected async onImageClick(winner: GalleryImage): Promise<void> {
    if (this.suppressNextClick || !this.canChooseImages()) {
      this.suppressNextClick = false;
      return;
    }

    const winnerSubjectId = GallerySortUtils.getSortSubjectId(winner);
    if (this.consistencyCheck) {
      await this.answerConsistencyCheck(winnerSubjectId);
      return;
    }

    this.stateService.imageSort.answer(winnerSubjectId);
    this.persistSortState();
    this.refreshComparisonRelations();
  }

  protected async onComparisonImageClick(image: GalleryImage): Promise<void> {
    if (!this.isMobileComparisonLayout()) {
      await this.onImageClick(image);
      return;
    }

    if (this.suppressNextClick) {
      this.suppressNextClick = false;
      return;
    }

    this.openFullscreen(image);
  }

  protected onComparisonScroll(element: HTMLElement): void {
    if (this.isMobileComparisonLayout()) {
      this.mobileComparisonIndex = this.getClosestComparisonIndex(element);
    }
  }

  protected async chooseCurrentComparisonImage(event: MouseEvent): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    if (!this.comparison) {
      return;
    }

    const comparisonElement = this.comparisonContainer?.nativeElement;
    if (comparisonElement) {
      this.mobileComparisonIndex = this.getClosestComparisonIndex(comparisonElement);
    }

    await this.onImageClick(this.comparison[this.mobileComparisonIndex]);
  }

  protected showMobileComparisonPage(index: 0 | 1, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.clearLongPressTimer();
    const comparisonElement = this.comparisonContainer?.nativeElement;
    const columns = Array.from(comparisonElement?.querySelectorAll<HTMLElement>(':scope > .comparison-column') ?? []);
    if (!comparisonElement || columns.length < 2) {
      return;
    }

    this.mobileComparisonIndex = index;
    comparisonElement.scrollTo({
      top: columns[index].offsetTop - columns[0].offsetTop,
      behavior: 'smooth'
    });
  }

  public onEnterTournament(): void {
    this.consistencyChecksOnly = false;
    this.resetMobileComparisonPage();
    this.clearConsistencyCheck();
    const before = JSON.stringify(this.stateService.sortState ?? null);
    this.stateService.imageSort.start(this.getSortableSubjectIds(), this.stateService.sortState);
    this.stateService.sortState = this.stateService.imageSort.getState();
    if (JSON.stringify(this.stateService.sortState) !== before) {
      this.serializationService.save(true);
    }
    this.refreshComparisonRelations();
    this.rankingRow?.resetPosition();
  }

  public onLeaveTournament(): void {
    this.consistencyChecksOnly = false;
    this.clearConsistencyCheck();
    this.comparison = null;
    this.rowActiveImage = null;
    this.updateComparisonImageReadiness();
  }

  public get hasActiveRankingImage(): boolean {
    return !this.consistencyChecksOnly && !!(this.isRankedRowMode ? this.rowActiveImage : this.comparison);
  }

  public get resultsFocusSubjectId(): string | null {
    return this.consistencyCheck ? this.lowerRankedSubjectId(this.consistencyCheck) : GallerySortUtils.getSortSubjectId(this.comparison?.[1]);
  }

  public resetActiveImage(): void {
    this.clearLongPressTimer();
    this.clearConsistencyCheck();
    this.stateService.imageSort.resetActiveInsertion();
    this.persistSortState();
    this.refreshComparisonRelations();
    this.rankingRow?.resetPosition();
  }

  public skipActiveImage(): void {
    this.clearLongPressTimer();
    this.clearConsistencyCheck();
    this.stateService.imageSort.skipActiveInsertion();
    this.persistSortState();
    this.refreshComparisonRelations();
  }

  public resetSort(): void {
    this.resetMobileComparisonPage();
    this.clearConsistencyCheck();
    this.stateService.sortState = null;
    this.stateService.imageSort.start(this.getSortableSubjectIds(), null);
    this.persistSortState();
    this.refreshComparisonRelations();
    this.rankingRow?.resetPosition();
  }

  protected onImageContextMenu(image: GalleryImage, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.openFullscreen(image);
  }

  protected onImageTouchStart(image: GalleryImage): void {
    if (!image) return;
    this.clearLongPressTimer();
    this.longPressTimer = window.setTimeout(() => {
      this.suppressNextClick = true;
      this.openFullscreen(image);
    }, this.longPressDelayMs);
  }

  protected onImageTouchEnd(): void {
    this.clearLongPressTimer();
  }

  protected onImageTouchMove(): void {
    this.clearLongPressTimer();
  }

  protected onComparisonImageDisplayed(index: 0 | 1, image: GalleryImage, displayedSrc: string): void {
    if (!this.comparisonImageIds || this.comparisonImageIds[index] !== image.id) {
      return;
    }

    if (displayedSrc !== image.contentLink && displayedSrc !== this.galleryUtils.getPlaceholderSrc(image)) {
      return;
    }

    this.comparisonImagesReady[index] = true;
  }

  protected openFullscreen(image: GalleryImage): void {
    if (!image) return;
    this.stateService.fullscreenImage.set(image);
  }

  protected hasGroupNavigation(image: GalleryImage): boolean {
    return this.getGroupImages(image).length > 1;
  }

  protected showPreviousGroupImage(index: 0 | 1, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.setComparisonImage(index, this.getSiblingGroupImage(this.comparison[index], -1));
  }

  protected showNextGroupImage(index: 0 | 1, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.setComparisonImage(index, this.getSiblingGroupImage(this.comparison[index], 1));
  }

  protected compareAgainst(image: GalleryImage, event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.clearLongPressTimer();
    if (this.suppressNextClick) {
      this.suppressNextClick = false;
      return;
    }
    if (this.stateService.imageSort.setComparisonOpponent(GallerySortUtils.getSortSubjectId(image))) {
      this.refreshComparisonRelations();
    }
  }

  public refreshComparisonRelations(): void {
    if (this.stateService.viewMode === 'masonry') return;
    this.clearInvalidConsistencyCheck();
    const eligible = this.matchingSubjectIds();
    if (eligible && !this.consistencyCheck && !this.consistencyChecksOnly && this.stateService.imageSort.selectMatchingPendingImage(eligible)) {
      this.stateService.sortState = this.stateService.imageSort.getState();
      this.serializationService.save();
    }
    const activeId = this.stateService.imageSort.activeInsertion?.imageId;
    this.rowActiveImage = activeId ? GallerySortUtils.resolveSubjectImage(activeId, this.stateService.images, this.stateService.imageGroups) : null;
    if (eligible) this.rowActiveImage = GallerySortUtils.getMatchingRepresentative(this.rowActiveImage) ?? null;
    const rankedIds = this.stateService.imageSort.rankedImageIds;
    if (this.consistencyChecksOnly && !this.consistencyCheck) {
      this.consistencyCheck = this.createConsistencyCheck();
    }
    if (this.isRankedRowMode) {
      const subjects = rankedIds.map(id => ({ id, image: GallerySortUtils.resolveSubjectImage(id, this.stateService.images, this.stateService.imageGroups) ?? null }));
      if (subjects.length !== this.rankedSubjects.length || subjects.some((subject, index) => subject.id !== this.rankedSubjects[index].id || subject.image !== this.rankedSubjects[index].image)) {
        this.rankedSubjects = subjects;
      }
    }
    this.comparison = this.getCurrentComparison();
    this.updateComparisonImageReadiness();
    if (!this.isRankedRowMode && this.comparison && !this.consistencyCheck && this.stateService.settings?.showComparisonRelations) {
      const rightOverlay = this.stateService.imageSort.getOverlayIds(GallerySortUtils.getSortSubjectId(this.comparison[1]));
      this.winnersRight = this.resolveImages([...rightOverlay.winners].reverse());
      this.losersRight = this.resolveImages(rightOverlay.losers);
      this.winnersRightBoundaryIndex = this.getComparisonBoundaryIndex(this.winnersRight);
      this.losersRightBoundaryIndex = this.getComparisonBoundaryIndex(this.losersRight);
      return;
    }

    this.winnersRight = [];
    this.losersRight = [];
    this.winnersRightBoundaryIndex = -1;
    this.losersRightBoundaryIndex = -1;
  }

  private getComparisonBoundaryIndex(images: GalleryImage[]): number {
    return images.findIndex(image => !this.stateService.imageSort.canCompareAgainstRankedImage(GallerySortUtils.getSortSubjectId(image)));
  }

  private getCurrentComparison(): [GalleryImage, GalleryImage] {
    const comparisonIds = this.consistencyCheck?.comparisonSubjectIds
      ?? (this.consistencyChecksOnly ? null : this.stateService.imageSort.currentComparisonIds);
    if (!comparisonIds) {
      return null;
    }

    const filterActive = this.matchingImages() !== null;
    const activeImage = this.resolveComparisonImage(comparisonIds[0], this.comparison?.[0], filterActive);
    const opponentImage = this.resolveComparisonImage(comparisonIds[1], this.comparison?.[1], filterActive && !!this.consistencyCheck);
    return activeImage && opponentImage ? [activeImage, opponentImage] : null;
  }

  private resolveComparisonImage(subjectId: string, displayed: GalleryImage | undefined, filtered: boolean): GalleryImage | undefined {
    const image = GallerySortUtils.resolveSubjectImage(subjectId, this.stateService.images, this.stateService.imageGroups);
    if (displayed && image?.group?.images.includes(displayed)
      && (!filtered || (displayed.passesComparisonFilter && GoogleFileUtils.isImage(displayed)))) {
      return displayed;
    }
    return filtered ? GallerySortUtils.getMatchingRepresentative(image) : image;
  }

  private isMobileComparisonLayout(): boolean {
    return window.matchMedia(this.mobileComparisonMediaQuery).matches;
  }

  private getClosestComparisonIndex(element: HTMLElement): 0 | 1 {
    const columns = Array.from(element.querySelectorAll<HTMLElement>(':scope > .comparison-column'));
    if (columns.length < 2) {
      return 0;
    }

    const firstPageTop = 0;
    const secondPageTop = columns[1].offsetTop - columns[0].offsetTop;
    const firstDistance = Math.abs(element.scrollTop - firstPageTop);
    const secondDistance = Math.abs(element.scrollTop - secondPageTop);
    return secondDistance < firstDistance ? 1 : 0;
  }

  private resetMobileComparisonPage(): void {
    this.mobileComparisonIndex = 0;
    if (this.comparisonContainer) {
      this.comparisonContainer.nativeElement.scrollTop = 0;
    }
  }

  protected canChooseImages(): boolean {
    return !this.consistencyWarningOpen && this.comparisonImagesReady[0] && this.comparisonImagesReady[1];
  }

  protected get isConsistencyCheckActive(): boolean {
    return !!this.consistencyCheck;
  }

  private updateComparisonImageReadiness(): void {
    const nextComparisonImageIds: [string, string] | null = this.comparison
      ? [
        this.comparison[0].id,
        this.comparison[1].id
      ]
      : null;

    if (
      this.comparisonImageIds?.[0] === nextComparisonImageIds?.[0]
      && this.comparisonImageIds?.[1] === nextComparisonImageIds?.[1]
    ) {
      return;
    }

    const previousComparisonImageIds = this.comparisonImageIds;
    const previousComparisonImagesReady = this.comparisonImagesReady;
    this.comparisonImageIds = nextComparisonImageIds;
    this.comparisonImagesReady = nextComparisonImageIds
      ? [
        previousComparisonImageIds?.[0] === nextComparisonImageIds[0] && previousComparisonImagesReady[0],
        previousComparisonImageIds?.[1] === nextComparisonImageIds[1] && previousComparisonImagesReady[1]
      ]
      : [false, false];
  }

  private resolveImages(imageIds: string[]): GalleryImage[] {
    return imageIds.map(id => GallerySortUtils.resolveSubjectImage(id, this.stateService.images, this.stateService.imageGroups)).filter(Boolean);
  }

  private getInsertionPlacementPercent(position: number | undefined): number | null {
    const rankedCount = this.stateService.imageSort.rankedImageIds.length;
    if (position === undefined || rankedCount <= 0) {
      return null;
    }

    return Math.max(0, Math.min(100, (position / rankedCount) * 100));
  }

  private getSortableSubjectIds(): string[] {
    return GallerySortUtils.getSortableSubjectIds(this.stateService.images, this.stateService.imageGroups);
  }

  private getSiblingGroupImage(image: GalleryImage, offset: number): GalleryImage {
    const groupImages = this.getGroupImages(image);
    if (groupImages.length <= 1) {
      return image;
    }

    const currentIndex = Math.max(0, groupImages.indexOf(image));
    const nextIndex = (currentIndex + offset + groupImages.length) % groupImages.length;
    return groupImages[nextIndex];
  }

  private getGroupImages(image: GalleryImage): GalleryImage[] {
    const members = image?.group?.images ?? [];
    if (this.matchingImages() && (this.consistencyCheck || image === this.comparison?.[0])) {
      return members.filter(member => member.passesComparisonFilter && GoogleFileUtils.isImage(member));
    }
    return members;
  }

  private setComparisonImage(index: 0 | 1, image: GalleryImage): void {
    if (!this.comparison || !image) {
      return;
    }

    this.comparison = index === 0 ? [image, this.comparison[1]] : [this.comparison[0], image];
    this.updateComparisonImageReadiness();
  }

  private persistSortState(): void {
    this.stateService.sortState = this.stateService.imageSort.getState();
    this.serializationService.save(true);
  }

  private createConsistencyCheck(): ImageRankingConsistencyCheck | null {
    const eligible = this.matchingSubjectIds();
    const ranked = this.stateService.imageSort.rankedImageIds;
    return ImageRankingConsistencyUtils.createCheck(eligible ? ranked.filter(id => eligible.has(id)) : ranked);
  }

  private lowerRankedSubjectId(check: ImageRankingConsistencyCheck): string {
    const [left, right] = check.comparisonSubjectIds;
    const ranked = this.stateService.imageSort.rankedImageIds;
    return ranked.indexOf(left) > ranked.indexOf(right) ? left : right;
  }

  private async answerConsistencyCheck(winnerSubjectId: string): Promise<void> {
    const consistencyCheck = this.consistencyCheck;
    if (!consistencyCheck || !consistencyCheck.comparisonSubjectIds.includes(winnerSubjectId)) {
      return;
    }

    if (winnerSubjectId !== this.lowerRankedSubjectId(consistencyCheck)) {
      this.clearConsistencyCheck();
      this.refreshComparisonRelations();
      return;
    }

    this.consistencyWarningOpen = true;
    try {
      const openRanking = await this.dialogService.createConfirmation({
        title: 'Warning',
        messages: ['You chose the lower-ranked image.'],
        positiveButtonText: 'Show in Results',
        negativeButtonText: 'OK'
      });
      if (openRanking && this.consistencyCheck === consistencyCheck) this.showInRanking.emit(winnerSubjectId);
    } finally {
      if (this.consistencyCheck === consistencyCheck) {
        this.consistencyWarningOpen = false;
      }
    }
  }

  private clearInvalidConsistencyCheck(): void {
    if (!this.consistencyCheck) {
      return;
    }

    const rankedSubjectIds = this.stateService.imageSort.rankedImageIds;
    const eligible = this.matchingSubjectIds();
    if (this.consistencyCheck.comparisonSubjectIds.some(id => !rankedSubjectIds.includes(id) || (eligible && !eligible.has(id)))) {
      this.clearConsistencyCheck();
    }
  }

  private clearConsistencyCheck(): void {
    this.consistencyCheck = null;
    this.consistencyWarningOpen = false;
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer === null) return;
    window.clearTimeout(this.longPressTimer);
    this.longPressTimer = null;
  }

}
