import { Injectable } from "@angular/core";
import { ApplicationService } from "src/app/shared/services/application.service";
import { SortState } from "src/app/shared/classes/binary-insertion-sort.class";
import { ArrayUtils } from "src/app/shared/utils/array.utils";
import { DialogService } from "../../shared/services/dialog.service";
import { GroupManagerComponent } from "../dialogs/group-manager/group-manager.component";
import { ImageOptionsComponent } from "../dialogs/image-options/image-options.component";
import { TagManagerComponent } from "../dialogs/tag-manager/tag-manager.component";
import { GalleryGroup } from "../models/gallery-group.class";
import { GalleryImage } from "../models/gallery-image.class";
import { Tag } from "../models/tag.class";
import { GallerySortUtils } from "../utils/gallery-sort.utils";
import { FilterService } from "./filter.service";
import { GalleryGoogleDriveService } from "./gallery-google-drive.service";
import { GallerySerializationService } from "./gallery-serialization.service";
import { GalleryStateService } from "./gallery-state.service";

@Injectable({
  providedIn: 'root',
})
export class GalleryService {

  private readonly googleLensProxyUrl: string = 'https://image-proxy.mazak-miso.workers.dev/img';

  public constructor(
    private serializationService: GallerySerializationService,
    private dialogService: DialogService,
    private filterService: FilterService,
    private stateService: GalleryStateService,
    private applicationService: ApplicationService,
    private googleService: GalleryGoogleDriveService
  ) { }

  // TODO move dialog result functionality here
  public openImageGroupEditor(group?: GalleryGroup): void {
    this.dialogService.create(GroupManagerComponent, { sourceGroup: group });
  }

  public openTagOptions(tag: Tag): void {
    this.dialogService.create(TagManagerComponent, { tag: tag });
  }

  public openImageOptions(image: GalleryImage): void {
    this.dialogService.create(ImageOptionsComponent, { image: image });
  }

  public openYandexRIS(event: MouseEvent, target: GalleryImage): void {
    window.open('https://yandex.com/images/search?rpt=imageview&url=' + encodeURIComponent(target.thumbnailLink.replace(/=s\d+/u, '=s9999')), '_blank');
  }

  public openGoogleRIS(event: MouseEvent, target: GalleryImage): void {
    const imageUrl: string = target.contentLink.replace(/=s\d+/u, '=s9999');
    const proxyUrl: string = this.googleLensProxyUrl + '?url=' + encodeURIComponent(imageUrl);
    window.open('https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(proxyUrl), '_blank');
  }

  public async delete(image: GalleryImage, archive: boolean, askForConfirmation: boolean = true): Promise<void> {
    if (askForConfirmation && !await this.dialogService.createConfirmation({ title: 'Confirmation', messages: ['Are you sure you want to ' + (archive ? 'archive' : 'delete') + ' this image?'], positiveButtonText: 'Delete', negativeButtonText: 'Cancel' })) {
      return;
    }

    this.applicationService.loading.set(true);

    if (archive) {
      await this.googleService.move(image.id, image.parentFolderId, this.stateService.archiveFolderId);
    } else {
      await this.googleService.trash(image.id);
    }

    const previousSortState = this.stateService.imageSort.getState();
    const removedSortSubjectId = GallerySortUtils.getSortSubjectId(image);
    ArrayUtils.remove(this.stateService.images, this.stateService.images.find(i => i.id == image.id));

    let nextTarget: GalleryImage = null;
    let survivorId: string | null = null;

    if (image.group) {
      const index: number = image.group.images.indexOf(image);
      nextTarget = image.group.images[index + 1] || image.group.images[index - 1];

      if (image.group.images.length > 2) {
        ArrayUtils.remove(image.group.images, image);
      } else {
        ArrayUtils.remove(this.stateService.imageGroups, image.group);
        for (const groupImage of image.group.images) {
          delete groupImage.group;
        }
        survivorId = GallerySortUtils.getSortSubjectId(nextTarget);
      }
    }

    const sortableSubjectIds = GallerySortUtils.getSortableSubjectIds(this.stateService.images, this.stateService.imageGroups);
    let nextSortState = previousSortState;
    if (survivorId && sortableSubjectIds.includes(survivorId)) {
      const replaceGroupId = (id: string) => id === removedSortSubjectId ? survivorId : id;
      const active = previousSortState.activeInsertion;
      nextSortState = {
        sortedTopId: replaceGroupId(previousSortState.sortedTopId),
        sortedBottomId: replaceGroupId(previousSortState.sortedBottomId),
        rankedImageIds: previousSortState.rankedImageIds.map(replaceGroupId),
        pendingImageIds: previousSortState.pendingImageIds.map(replaceGroupId),
        activeInsertion: active && { ...active, imageId: replaceGroupId(active.imageId) }
      };
    } else if (removedSortSubjectId && !sortableSubjectIds.includes(removedSortSubjectId)) {
      this.stateService.imageSort.removeImageId(removedSortSubjectId);
      nextSortState = this.stateService.imageSort.getState();
    }

    this.stateService.imageSort.start(sortableSubjectIds, nextSortState);
    this.stateService.sortState = this.stateService.imageSort.getState();
    const activeRankingReset = this.didActiveRankingReset(previousSortState, this.stateService.sortState);

    this.filterService.updateFilters();

    this.stateService.fullscreenImage.set(nextTarget);

    this.serializationService.save(true);
    this.applicationService.loading.set(false);

    if (activeRankingReset) {
      this.dialogService.createMessage({
        title: 'Image Ranking Reset',
        messages: [
          'The active image ranking was reset because the comparison set changed.',
          'Compare the active image again from the beginning.'
        ]
      });
    }
  }

  public toggleFavorite(image: GalleryImage): void {
    image.heart = !image.heart;
    this.filterService.updateFilters(image);
    this.serializationService.save();
  }

  public toggleBookmark(image: GalleryImage): void {
    image.bookmark = !image.bookmark;
    this.filterService.updateFilters(image);
    this.serializationService.save();
  }

  public updateNote(image: GalleryImage, note: string): void {
    image.note = note;
    this.serializationService.save();
  }

  private didActiveRankingReset(previousState: SortState, nextState: SortState): boolean {
    const previousActiveInsertion = previousState?.activeInsertion;
    const nextActiveInsertion = nextState?.activeInsertion;

    if (!previousActiveInsertion || !nextActiveInsertion || previousActiveInsertion.imageId !== nextActiveInsertion.imageId) {
      return false;
    }

    const wasAlreadyStartingOver = previousActiveInsertion.low === 0 && previousActiveInsertion.high === previousState.rankedImageIds.length;
    if (wasAlreadyStartingOver) {
      return false;
    }

    return nextActiveInsertion.low === 0
      && nextActiveInsertion.high === nextState.rankedImageIds.length
      && (previousActiveInsertion.low !== nextActiveInsertion.low || previousActiveInsertion.high !== nextActiveInsertion.high);
  }

}
