
import { Component, OnInit } from '@angular/core';
import { DialogContainerConfiguration } from 'src/app/shared/components/dialog/dialog-container-configuration.interface';
import { DialogContentBase } from 'src/app/shared/components/dialog/dialog-content-base.class';
import { DragDropDirective } from 'src/app/shared/directives/dragdrop.directive';
import { DialogService } from 'src/app/shared/services/dialog.service';
import { SortState } from 'src/app/shared/classes/binary-insertion-sort.class';
import { ArrayUtils } from 'src/app/shared/utils/array.utils';
import { GalleryGroup } from '../../models/gallery-group.class';
import { GalleryImage } from '../../models/gallery-image.class';
import { FilterService } from '../../services/filter.service';
import { GalleryStateService } from '../../services/gallery-state.service';
import { GallerySerializationService } from '../../services/gallery-serialization.service';
import { GallerySortUtils } from '../../utils/gallery-sort.utils';

@Component({
  selector: 'app-group-manager',
  imports: [
    DragDropDirective
  ],
  templateUrl: './group-manager.component.html',
  styleUrls: ['./group-manager.component.scss']
})
export class GroupManagerComponent extends DialogContentBase<void, {}> implements OnInit {

  public override inputs: { sourceGroup: GalleryGroup };

  public override configuration: DialogContainerConfiguration = {
    title: 'Image Group Manager',
    headerButtons: [{
      iconClass: 'fa-solid fa-times',
      click: () => this.close()
    }],
    footerButtons: [{
      text: () => 'Disband',
      hidden: () => this.inputs.sourceGroup == null,
      click: () => {
        this.dialogService.createConfirmation({ title: 'Confirmation: Disband Image Group', messages: ['Are you sure you want to disband this group of images?'] }).then(success => {
          if (success) {
            this.disband();
          }
        });
      }
    }, {
      text: () => 'Cancel',
      click: () => this.close()
    }, {
      text: () => 'Save',
      disabled: () => this.stateService.groupEditorGroup.images.length < 2,
      click: () => this.submit()
    }],
    hideClickOverlay: true,
    dockAtBottomOnMobile: true
  }

  constructor(
    private filterService: FilterService,
    private serializationService: GallerySerializationService,
    protected stateService: GalleryStateService,
    protected dialogService: DialogService
  ) {
    super();
  }

  ngOnInit(): void {
    this.stateService.groupEditorGroup = { id: this.inputs.sourceGroup?.id, images: this.inputs.sourceGroup ? [...this.inputs.sourceGroup.images] : [] };
    this.filterService.updateFilters();
  }

  protected removeImage(image: GalleryImage): void {
    ArrayUtils.remove(this.stateService.groupEditorGroup.images, image);
  }

  private disband(): void {
    const group: GalleryGroup = this.inputs.sourceGroup;
    if (!group || !ArrayUtils.remove(this.stateService.imageGroups, group)) return;

    for (const groupImage of group.images) {
      delete groupImage.group;
    }
    this.reconcileDisbandedGroupSortState(group);
    this.serializationService.save(true);
    this.close();
  }

  private reconcileDisbandedGroupSortState(group: GalleryGroup): void {
    const sort = this.stateService.imageSort;
    const state = sort.getState();
    const groupSubjectId = GallerySortUtils.groupSubjectId(group.id);
    const subjectIds = GallerySortUtils.getSortableSubjectIds(this.stateService.images, this.stateService.imageGroups);
    const sortableIds = new Set(subjectIds);
    const memberIds = group.images.map(image => GallerySortUtils.imageSubjectId(image.id))
      .filter(id => sortableIds.has(id));
    const rank = state.rankedImageIds.indexOf(groupSubjectId);

    if (rank === -1) {
      state.pendingImageIds.push(...memberIds);
    } else {
      state.rankedImageIds.splice(rank, 1, ...memberIds);
      if (state.sortedTopId === groupSubjectId) state.sortedTopId = memberIds.at(-1);
      if (state.sortedBottomId === groupSubjectId) state.sortedBottomId = memberIds[0];

      // Move insertion boundaries after the replaced rank by the change in ranked length.
      const active = state.activeInsertion;
      const rankChange = memberIds.length - 1;
      if (active) {
        if (rank < active.low) active.low += rankChange;
        if (rank < active.high) active.high += rankChange;
      }
    }

    sort.start(subjectIds, state);
    this.stateService.sortState = sort.getState();
  }

  public override submit(): void {
    const sourceGroup: GalleryGroup = this.inputs.sourceGroup;
    const editorGroup: GalleryGroup = this.stateService.groupEditorGroup;
    if (editorGroup.images.length > 0) {
      const previousImages = sourceGroup ? [...sourceGroup.images] : [];
      const groupId = sourceGroup?.id ?? this.serializationService.createGroupId();

      if (sourceGroup) {
        sourceGroup.images.forEach(image => image.group = null);
        sourceGroup.images = [...editorGroup.images];
        sourceGroup.images.forEach(image => image.group = sourceGroup);
      } else {
        editorGroup.id = groupId;
        this.stateService.imageGroups.push(editorGroup);
        editorGroup.images.forEach(image => image.group = editorGroup);
      }

      this.reconcileGroupSortState(previousImages, [...editorGroup.images], groupId);
      this.serializationService.save(true);
      this.close();
    }
  }

  public close(): void {
    this.stateService.groupEditorGroup = null;
    this.filterService.updateFilters();
    this.resolve();
  }

  private reconcileGroupSortState(previousImages: GalleryImage[], nextImages: GalleryImage[], groupId: string): void {
    const currentState = this.stateService.imageSort.getState();
    const nextSubjectIds = GallerySortUtils.getSortableSubjectIds(this.stateService.images, this.stateService.imageGroups);
    const nextSubjectSet = new Set(nextSubjectIds);
    const previousImageSubjects = previousImages.map(image => GallerySortUtils.imageSubjectId(image.id));
    const nextImageSubjects = nextImages.map(image => GallerySortUtils.imageSubjectId(image.id));
    const removedImageSubjects = previousImageSubjects.filter(subjectId => !nextImageSubjects.includes(subjectId));
    const addedImageSubjects = nextImageSubjects.filter(subjectId => !previousImageSubjects.includes(subjectId));
    const groupSubjectId = GallerySortUtils.groupSubjectId(groupId);
    const groupRankSourceId = this.getGroupRankSourceId(currentState, previousImages, nextImages, addedImageSubjects, groupSubjectId);
    const droppedSubjectIds = new Set<string>([...nextImageSubjects, ...removedImageSubjects]);
    const forcePendingSubjectIds = new Set<string>(removedImageSubjects);

    if (groupRankSourceId !== groupSubjectId) {
      droppedSubjectIds.add(groupSubjectId);
    }

    if (!groupRankSourceId) {
      forcePendingSubjectIds.add(groupSubjectId);
    }

    const rankedImageIds: string[] = [];
    for (const subjectId of currentState.rankedImageIds) {
      const replacementSubjectId = subjectId === groupRankSourceId ? groupSubjectId : subjectId;
      if (rankedImageIds.includes(replacementSubjectId)) {
        continue;
      }

      if (subjectId === groupRankSourceId && nextSubjectSet.has(groupSubjectId)) {
        rankedImageIds.push(groupSubjectId);
        continue;
      }

      if (!droppedSubjectIds.has(subjectId) && nextSubjectSet.has(subjectId)) {
        rankedImageIds.push(subjectId);
      }
    }

    const pendingImageIds = currentState.pendingImageIds
      .filter(subjectId => !droppedSubjectIds.has(subjectId) && nextSubjectSet.has(subjectId));
    forcePendingSubjectIds.forEach(subjectId => {
      if (nextSubjectSet.has(subjectId) && !rankedImageIds.includes(subjectId) && !pendingImageIds.includes(subjectId)) {
        pendingImageIds.push(subjectId);
      }
    });

    const activeInsertion = currentState.activeInsertion
      && nextSubjectSet.has(currentState.activeInsertion.imageId)
      && !droppedSubjectIds.has(currentState.activeInsertion.imageId)
      ? { ...currentState.activeInsertion }
      : null;

    const nextState: SortState = {
      ...currentState,
      rankedImageIds,
      pendingImageIds,
      activeInsertion
    };

    this.stateService.imageSort.start(
      nextSubjectIds,
      nextState
    );
    this.stateService.sortState = this.stateService.imageSort.getState();
  }

  private getGroupRankSourceId(
    currentState: SortState,
    previousImages: GalleryImage[],
    nextImages: GalleryImage[],
    addedImageSubjects: string[],
    groupSubjectId: string
  ): string | null {
    const rankedSubjectIds = new Set(currentState.rankedImageIds);
    const firstNextImageSubjectId = GallerySortUtils.imageSubjectId(nextImages[0].id);
    const firstImageWasAdded = addedImageSubjects.includes(firstNextImageSubjectId);
    if (previousImages.length && firstImageWasAdded) {
      return rankedSubjectIds.has(firstNextImageSubjectId) ? firstNextImageSubjectId : null;
    }

    if (previousImages.length && rankedSubjectIds.has(groupSubjectId)) {
      return groupSubjectId;
    }

    for (const image of nextImages) {
      const subjectId = GallerySortUtils.imageSubjectId(image.id);
      if (rankedSubjectIds.has(subjectId)) {
        return subjectId;
      }
    }

    return rankedSubjectIds.has(groupSubjectId) ? groupSubjectId : null;
  }

}
