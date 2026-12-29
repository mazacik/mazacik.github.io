import { Component, ElementRef, HostListener, ViewChild, computed, effect, input, output, signal, untracked, viewChildren } from '@angular/core';
import { GalleryImage } from 'src/app/gallery/models/gallery-image.class';
import { Tag } from '../../models/tag.class';
import { ImageComponent } from 'src/app/shared/components/image/image.component';
import { GalleryUtils } from '../../../shared/utils/gallery.utils';
import { DialogService } from '../../../shared/services/dialog.service';
import { GallerySerializationService } from '../../services/gallery-serialization.service';
import { GalleryStateService } from '../../services/gallery-state.service';
import { GallerySortUtils } from '../../utils/gallery-sort.utils';
import { GalleryFeatures } from '../../constants/gallery-features';
import { ImageRankingConsistencyCheck, ImageRankingConsistencyUtils } from './image-ranking-consistency.utils';
import { ImageRankingRowComponent, RankedRowPlacement, RankedRowSubject } from './image-ranking-row.component';
import { InspectImageDirective } from './inspect-image.directive';
import { ComparisonGroupNavigationComponent } from './comparison-group-navigation.component';

@Component({
  selector: 'app-image-tournament',
  imports: [ImageComponent, ImageRankingRowComponent, InspectImageDirective, ComparisonGroupNavigationComponent],
  templateUrl: './image-tournament.component.html',
  styleUrls: ['./image-tournament.component.scss']
})
export class ImageTournamentComponent {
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
  public readonly relationTagMatches = input<Set<Tag>[]>([]);
  private readonly relations = signal<{ side: string; images: GalleryImage[] }[]>([]);
  protected readonly relationColumns = computed(() => {
    const terms = this.relationTagMatches();
    return this.relations().map(({ side, images }) => {
      const visible = terms.length ? images.map(image => GallerySortUtils.matchingMember(image, terms)).filter(Boolean) : images;
      return { side, images: visible, boundary: this.getComparisonBoundaryIndex(visible) };
    });
  });
  protected comparisonImagesReady: [boolean, boolean] = [false, false];
  protected mobileComparisonIndex: 0 | 1 = 0;
  private comparisonImageIds: [string, string] | null = null;
  private readonly inspectedImages = viewChildren(InspectImageDirective);
  protected suppressNextClick: boolean = false;
  private consistencyCheck: ImageRankingConsistencyCheck | null = null;
  private consistencyWarningOpen: boolean = false;
  public consistencyChecksOnly = false;
  public readonly showInRanking = output<string>();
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
    this.comparisonContainer?.nativeElement.querySelectorAll<HTMLElement>('.side-column').forEach(column => column.scrollTop = 0);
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

  public resumePending(): void {
    if (this.stateService.imageSort.resumePending()) this.persistSortState();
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
      if (image.group) this.setComparisonImage(1, image);
    }
  }

  public refreshComparisonRelations(): void {
    if (this.stateService.viewMode === 'masonry') return;
    const activeId = this.stateService.imageSort.activeInsertion?.imageId;
    this.rowActiveImage = activeId ? GallerySortUtils.resolveSubjectImage(activeId, this.stateService.images, this.stateService.imageGroups) : null;
    const rankedIds = this.stateService.imageSort.rankedImageIds;
    if (this.consistencyChecksOnly) {
      if (this.consistencyCheck?.comparisonSubjectIds.some(id => !rankedIds.includes(id))) {
        this.clearConsistencyCheck();
      }
      this.consistencyCheck ??= ImageRankingConsistencyUtils.createCheck(rankedIds);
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
      this.relations.set([
        { side: 'winners', images: this.resolveImages([...rightOverlay.winners].reverse()) },
        { side: 'losers', images: this.resolveImages(rightOverlay.losers) }
      ]);
      return;
    }

    this.relations.set([]);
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

    const activeImage = this.resolveComparisonImage(comparisonIds[0], this.comparison?.[0]);
    const opponentImage = this.resolveOpponent(comparisonIds[1]);
    return activeImage && opponentImage ? [activeImage, opponentImage] : null;
  }

  private resolveOpponent(subjectId: string): GalleryImage {
    const opponent = this.resolveComparisonImage(subjectId, this.comparison?.[1]);
    // Typing filters the columns immediately, but shouldn't reroll the current pair.
    const terms = untracked(this.relationTagMatches);
    if (!terms.length || this.consistencyChecksOnly || this.isRankedRowMode || !this.stateService.settings?.showComparisonRelations) {
      return opponent;
    }

    const match = GallerySortUtils.matchingMember(opponent, terms);
    if (match) return match;

    const sort = this.stateService.imageSort;
    const { low, high } = sort.activeInsertion;
    const center = sort.rankedImageIds.indexOf(subjectId);
    for (let distance = 1; center - distance >= low || center + distance < high; distance++) {
      for (const index of [center - distance, center + distance]) {
        if (index < low || index >= high) continue;
        const id = sort.rankedImageIds[index];
        const candidate = GallerySortUtils.matchingMember(this.resolveComparisonImage(id), terms);
        if (candidate) {
          sort.setComparisonOpponent(id);
          return candidate;
        }
      }
    }
    return opponent;
  }

  private resolveComparisonImage(subjectId: string, displayed?: GalleryImage): GalleryImage {
    const image = GallerySortUtils.resolveSubjectImage(subjectId, this.stateService.images, this.stateService.imageGroups);
    return image?.group?.images.includes(displayed) ? displayed : image;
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

  protected setComparisonImage(index: 0 | 1, image: GalleryImage): void {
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

  private clearConsistencyCheck(): void {
    this.consistencyCheck = null;
    this.consistencyWarningOpen = false;
  }

  private clearLongPressTimer(): void {
    this.inspectedImages().forEach(image => image.cancelHold());
  }
}
