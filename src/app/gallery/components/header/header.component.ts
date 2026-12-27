import { NgClass, NgTemplateOutlet } from '@angular/common';
import { Component } from '@angular/core';
import { ApplicationService, HEADER_SECTIONS, HeaderAction, HeaderClasses } from 'src/app/shared/services/application.service';

@Component({
  selector: 'app-header',
  imports: [
    NgClass,
    NgTemplateOutlet
  ],
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss']
})
export class HeaderComponent {

  protected readonly sections = HEADER_SECTIONS;

  constructor(
    protected applicationService: ApplicationService
  ) { }

  protected resolveClasses(classes?: HeaderClasses | (() => HeaderClasses)): HeaderClasses | undefined {
    if (!classes) {
      return undefined;
    }
    return typeof classes === 'function' ? classes() : classes;
  }

  protected isStackedClasses(classes?: HeaderClasses): classes is string[] {
    return Array.isArray(classes) && classes.length > 1;
  }

  protected isDisabled(action: HeaderAction): boolean {
    if (this.applicationService.mobileSettingsOpen()) return true;
    const disabled = action.disabled;
    return typeof disabled === 'function' ? disabled() : !!disabled;
  }

  protected isHidden(action: HeaderAction): boolean {
    const hidden = action.hidden;
    return typeof hidden === 'function' ? hidden() : !!hidden;
  }

  protected getTooltip(action: HeaderAction): string {
    const tooltip = action.tooltip;
    return typeof tooltip === 'function' ? tooltip() : tooltip;
  }

  protected onClick(action: HeaderAction): void {
    if (action.onClick && !this.isDisabled(action) && !this.isHidden(action)) action.onClick();
  }

  protected onContextMenu(action: HeaderAction, event: MouseEvent): void {
    if (!action.onContextMenu || this.isDisabled(action) || this.isHidden(action)) return;
    event.preventDefault();
    action.onContextMenu();
  }

}
