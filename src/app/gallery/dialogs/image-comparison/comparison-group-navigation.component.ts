import { Component, input, output } from '@angular/core';
import { GoogleFileUtils } from '../../../shared/utils/google-file.utils';
import { GalleryImage } from '../../models/gallery-image.class';

@Component({
  selector: 'app-comparison-group-navigation',
  template: `
    @let members = groupImages;
    @if (members.length > 1) {
      <button type="button" class="icon-button fa-solid fa-chevron-left" title="Previous Group Image" (click)="step(members, -1)"></button>
      <button type="button" class="icon-button fa-solid fa-chevron-right" title="Next Group Image" (click)="step(members, 1)"></button>
    }
  `,
  styles: `
    @use 'src/styles/variables.scss';
    :host {
      display: flex;
      gap: variables.$gap-1;
      position: absolute;
      left: 50%;
      bottom: variables.$gap-2;
      transform: translateX(-50%);
      z-index: 10;
    }
  `
})
export class ComparisonGroupNavigationComponent {
  readonly image = input.required<GalleryImage>();
  readonly filtered = input.required<boolean>();
  readonly imageChange = output<GalleryImage>();

  protected get groupImages(): GalleryImage[] {
    const members = this.image().group?.images ?? [];
    return this.filtered() ? members.filter(member => member.passesComparisonFilter && GoogleFileUtils.isImage(member)) : members;
  }

  protected step(members: GalleryImage[], direction: -1 | 1): void {
    const index = Math.max(0, members.indexOf(this.image()));
    this.imageChange.emit(members[(index + direction + members.length) % members.length]);
  }
}
