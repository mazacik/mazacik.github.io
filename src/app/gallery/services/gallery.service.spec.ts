import { TestBed } from '@angular/core/testing';
import { SortState } from '../../shared/classes/binary-insertion-sort.class';
import { DialogService } from '../../shared/services/dialog.service';
import { GalleryImage } from '../models/gallery-image.class';
import { GallerySortUtils } from '../utils/gallery-sort.utils';
import { FilterService } from './filter.service';
import { GalleryGoogleDriveService } from './gallery-google-drive.service';
import { GallerySerializationService } from './gallery-serialization.service';
import { GalleryStateService } from './gallery-state.service';
import { GalleryService } from './gallery.service';

describe('removing a gallery image', () => {
  let state: GalleryStateService;
  let gallery: GalleryService;
  const image = (id: string, mimeType = 'image/jpeg') =>
    Object.assign(new GalleryImage(), { id, mimeType, thumbnailLink: id });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      { provide: GalleryGoogleDriveService, useValue: { async move() {}, async trash() {} } },
      { provide: GallerySerializationService, useValue: { save() {} } },
      { provide: FilterService, useValue: { updateFilters() {} } },
      { provide: DialogService, useValue: { createMessage() {} } }
    ] });
    state = TestBed.inject(GalleryStateService);
    gallery = TestBed.inject(GalleryService);
  });

  function start(members: GalleryImage[], sort: SortState): void {
    const group = { id: 'set', images: members };
    members.forEach(member => member.group = group);
    state.imageGroups.push(group);
    state.images.push(image('higher'), ...members, image('lower'), image('active'));
    state.imageSort.start(GallerySortUtils.getSortableSubjectIds(state.images, state.imageGroups), sort);
  }

  it('keeps the same rank as first members are deleted or archived, down to one image', async () => {
    const first = image('first'), second = image('second'), last = image('last');
    const activeInsertion = { imageId: 'image:active', low: 1, high: 2 };
    const sort = { rankedImageIds: ['image:higher', 'group:set', 'image:lower'], pendingImageIds: [], activeInsertion, sortedTopId: 'group:set' };
    start([first, second, last], sort);

    await gallery.delete(first, false, false);
    expect(state.sortState).toEqual(sort);
    expect(GallerySortUtils.resolveSubjectImage('group:set', state.images, state.imageGroups)).toBe(second);

    await gallery.delete(second, true, false);
    expect(state.imageGroups.length).toBe(0);
    expect(state.sortState).toEqual({ ...sort, rankedImageIds: ['image:higher', 'image:last', 'image:lower'], sortedTopId: 'image:last' });
  });

  it('continues a partially ranked group with the surviving image', async () => {
    const first = image('first'), second = image('second');
    const sort = {
      rankedImageIds: ['image:higher', 'image:lower'], pendingImageIds: ['image:active'],
      activeInsertion: { imageId: 'group:set', low: 1, high: 2 }
    };
    start([first, second], sort);
    await gallery.delete(second, false, false);
    expect(state.sortState).toEqual({ ...sort, activeInsertion: { imageId: 'image:first', low: 1, high: 2 } });
  });

  it('removes the rank when the only survivor is a video', async () => {
    const first = image('first');
    start([first, image('video', 'video/mp4')], {
      rankedImageIds: ['image:higher', 'group:set', 'image:lower', 'image:active'], pendingImageIds: [], activeInsertion: null
    });
    await gallery.delete(first, false, false);
    expect(state.sortState.rankedImageIds).toEqual(['image:higher', 'image:lower', 'image:active']);
  });

  it('keeps the surviving image in the same position in the pending queue', async () => {
    const first = image('first');
    const sort = {
      rankedImageIds: ['image:higher'], pendingImageIds: ['group:set', 'image:lower'],
      activeInsertion: { imageId: 'image:active', low: 0, high: 1 }
    };
    start([first, image('last')], sort);
    await gallery.delete(first, false, false);
    expect(state.sortState).toEqual({ ...sort, pendingImageIds: ['image:last', 'image:lower'] });
  });
});
