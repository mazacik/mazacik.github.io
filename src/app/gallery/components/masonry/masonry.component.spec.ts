import { TestBed } from '@angular/core/testing';
import { GalleryImage } from '../../models/gallery-image.class';
import { FilterService } from '../../services/filter.service';
import { GalleryStateService } from '../../services/gallery-state.service';
import { GalleryService } from '../../services/gallery.service';
import { TagService } from '../../services/tag.service';
import { MasonryComponent } from './masonry.component';

describe('Masonry group selection', () => {
  it('dims and blocks GIFs and videos only while editing a group', () => {
    TestBed.configureTestingModule({
      imports: [MasonryComponent],
      providers: [
        { provide: GalleryService, useValue: {} },
        { provide: TagService, useValue: {} }
      ]
    });
    const state = TestBed.inject(GalleryStateService);
    const files = ['image/jpeg', 'image/gif', 'video/mp4'].map(mimeType =>
      Object.assign(new GalleryImage(), {
        id: mimeType, mimeType, aspectRatio: 1,
        thumbnailLink: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
      }));
    TestBed.inject(FilterService).images.set(files);
    state.groupEditorGroup = { id: undefined, images: [] };
    const fixture = TestBed.createComponent(MasonryComponent);
    fixture.detectChanges();
    const bricks: NodeListOf<HTMLElement> = fixture.nativeElement.querySelectorAll('.masonry-brick');

    expect(Array.from(bricks, brick => brick.style.opacity)).toEqual(['1', '0.15', '0.15']);
    bricks.forEach(brick => brick.click());
    expect(state.groupEditorGroup.images).toEqual([files[0]]);
    expect(state.fullscreenImage()).toBeNull();
    bricks[0].click();
    expect(state.groupEditorGroup.images).toEqual([]);

    state.groupEditorGroup = null;
    fixture.detectChanges();
    for (const index of [1, 2]) {
      expect(bricks[index].style.opacity).toBe('1');
      bricks[index].click();
      expect(state.fullscreenImage()).toBe(files[index]);
    }
  });
});
