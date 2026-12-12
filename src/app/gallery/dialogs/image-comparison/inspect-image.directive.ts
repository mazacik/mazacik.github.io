import { Directive, OnChanges, OnDestroy, inject, input, output } from '@angular/core';
import { GalleryImage } from '../../models/gallery-image.class';
import { GalleryStateService } from '../../services/gallery-state.service';

@Directive({
  selector: '[inspectImage]',
  host: {
    '(contextmenu)': 'onContextMenu($event)',
    '(touchstart)': 'startHold($event)',
    '(touchend)': 'cancelHold()',
    '(touchmove)': 'cancelHold()',
    '(touchcancel)': 'cancelHold()'
  }
})
export class InspectImageDirective implements OnChanges, OnDestroy {
  readonly inspectImage = input.required<GalleryImage>();
  readonly longPressed = output<void>();
  private readonly state = inject(GalleryStateService);
  private timer?: number;

  protected onContextMenu(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.timer !== undefined) this.longPressed.emit();
    this.cancelHold();
    this.state.fullscreenImage.set(this.inspectImage());
  }

  protected startHold(event: TouchEvent): void {
    this.cancelHold();
    if (event.touches?.length > 1) return;
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      this.longPressed.emit();
      this.state.fullscreenImage.set(this.inspectImage());
    }, 500);
  }

  cancelHold(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
  }

  ngOnChanges(): void { this.cancelHold(); }
  ngOnDestroy(): void { this.cancelHold(); }
}
