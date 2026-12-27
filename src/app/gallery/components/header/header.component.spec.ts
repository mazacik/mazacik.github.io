import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { AppComponent } from '../../../app.component';
import { ApplicationSettingsComponent } from '../../../shared/dialogs/application-settings/application-settings.component';
import { AppConstants } from '../../../shared/constants/app.constants';
import { ApplicationService } from '../../../shared/services/application.service';
import { DialogService } from '../../../shared/services/dialog.service';
import { ScreenUtils } from '../../../shared/utils/screen.utils';
import { GalleryComponent } from '../../gallery.component';
import { ImageTournamentComponent } from '../../dialogs/image-comparison/image-tournament.component';
import { ImageTournamentLongestChainComponent } from '../../dialogs/image-comparison/image-tournament-longest-chain.component';
import { GalleryImage } from '../../models/gallery-image.class';
import { Tag } from '../../models/tag.class';
import { TagService } from '../../services/tag.service';
import { FilterService } from '../../services/filter.service';
import { GalleryGoogleDriveService } from '../../services/gallery-google-drive.service';
import { GallerySerializationService } from '../../services/gallery-serialization.service';
import { GalleryStateService } from '../../services/gallery-state.service';
import { GalleryService } from '../../services/gallery.service';
import { FilterComponent } from '../filter/filter.component';
import { FullscreenComponent } from '../fullscreen/fullscreen.component';
import { HeaderComponent } from './header.component';

describe('Comparison header layout', () => {
  it('navigates fullscreen groups with the previous and next arrows', async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryComponent, HeaderComponent],
      providers: [
        { provide: GalleryGoogleDriveService, useValue: {} },
        { provide: GallerySerializationService, useValue: { processData: async () => {} } }
      ]
    }).overrideComponent(GalleryComponent, { set: { imports: [FullscreenComponent], schemas: [NO_ERRORS_SCHEMA] } }).compileComponents();
    const gallery = TestBed.createComponent(GalleryComponent);
    const header = TestBed.createComponent(HeaderComponent);
    const state = TestBed.inject(GalleryStateService);
    const first = Object.assign(new GalleryImage(), { id: 'first', mimeType: 'image/jpeg' });
    const second = Object.assign(new GalleryImage(), { id: 'second', mimeType: 'image/jpeg' });
    first.group = second.group = { id: 'pair', images: [first, second] };
    state.fullscreenImage.set(first);
    gallery.detectChanges();
    await gallery.whenStable();
    gallery.detectChanges();
    header.detectChanges();
    const buttons = Array.from((gallery.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.group-navigation [title]'));
    expect(buttons.map(button => button.title)).toEqual(['Previous Group Image', 'Next Group Image']);
    expect(header.nativeElement.querySelector('[title="Random Image from Group"]')).toBeNull();
    buttons[1].click();
    expect(state.fullscreenImage()).toBe(second);
    gallery.componentInstance.processKeyboardShortcut(new KeyboardEvent('keydown', { code: 'KeyG' }));
    expect(state.fullscreenImage()).toBe(second);
    gallery.detectChanges();
    buttons[0].click();
    expect(state.fullscreenImage()).toBe(first);
  });

  it('saves the mobile footer preference and positions the header at the appropriate edge', async () => {
    const previous = localStorage.getItem(AppConstants.KEY_SETTINGS);
    try {
      localStorage.setItem(AppConstants.KEY_SETTINGS, JSON.stringify({ darkTheme: false, reduceDataUsage: true }));
      await TestBed.configureTestingModule({ imports: [AppComponent], providers: [provideRouter([])] }).compileComponents();
      const app = TestBed.inject(ApplicationService);
      const setting = app.getApplicationSettings().items.find(item => item.id === 'mobile-header-at-bottom');
      if (setting?.type !== 'toggle') throw new Error('Missing mobile header setting');
      const fixture = TestBed.createComponent(AppComponent);
      const root: HTMLElement = fixture.nativeElement;
      root.style.height = '500px';
      fixture.detectChanges();
      const header = root.querySelector<HTMLElement>('app-header');
      const content = root.querySelector<HTMLElement>('.app-content');
      expect(setting.getValue()).toBeFalse();
      expect(header.getBoundingClientRect().bottom).toBe(content.getBoundingClientRect().top);
      setting.onChange(true);
      fixture.detectChanges();
      if (ScreenUtils.isLargeScreen()) {
        expect(header.getBoundingClientRect().bottom).toBe(content.getBoundingClientRect().top);
      } else {
        expect(header.getBoundingClientRect().top).toBe(content.getBoundingClientRect().bottom);
      }
      expect(new ApplicationService(TestBed.inject(DialogService)).mobileHeaderAtBottom).toBeTrue();
      setting.onChange(false);
      fixture.detectChanges();
      expect(header.getBoundingClientRect().bottom).toBe(content.getBoundingClientRect().top);
    } finally {
      if (previous === null) localStorage.removeItem(AppConstants.KEY_SETTINGS);
      else localStorage.setItem(AppConstants.KEY_SETTINGS, previous);
    }
  });

  it('disables background controls only while Settings is open at mobile widths', async () => {
    await TestBed.configureTestingModule({ imports: [AppComponent], providers: [provideRouter([])] }).compileComponents();
    const largeScreen = spyOn(ScreenUtils, 'isLargeScreen').and.returnValue(false);
    const app = TestBed.inject(ApplicationService);
    const dialogs = TestBed.inject(DialogService);
    const filterClick = jasmine.createSpy('toggle filter');
    const filterEdit = jasmine.createSpy('edit filter');
    app.addHeaderButton('center', { id: 'filter', tooltip: 'Filter', classes: 'fa-filter', onClick: filterClick, onContextMenu: filterEdit });
    app.addHeaderButton('end', { id: 'settings', tooltip: 'Settings', classes: 'fa-gear', onClick: () => dialogs.create(ApplicationSettingsComponent) });
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const header = root.querySelector<HTMLElement>('app-header');
    const content = root.querySelector<HTMLElement>('.app-content');
    const filter = header.querySelector<HTMLElement>('[title="Filter"]');
    header.querySelector<HTMLElement>('[title="Settings"]').click();
    fixture.detectChanges();
    expect(header.inert && content.inert).toBeTrue();
    expect(header.querySelectorAll('.icon-button.disabled').length).toBe(2);
    filter.click();
    filter.dispatchEvent(new MouseEvent('contextmenu'));
    expect(filterClick).not.toHaveBeenCalled();
    expect(filterEdit).not.toHaveBeenCalled();

    largeScreen.and.returnValue(true);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    expect(header.inert || content.inert).toBeFalse();
    filter.click();
    expect(filterClick).toHaveBeenCalledTimes(1);

    largeScreen.and.returnValue(false);
    window.dispatchEvent(new Event('resize'));
    fixture.detectChanges();
    const settings = document.querySelector('app-application-settings');
    expect(settings.closest('[inert]')).toBeNull();
    const tabs = settings.querySelector('.tabs');
    expect(getComputedStyle(settings.querySelector('.settings-layout')).flexDirection).toBe('row');
    expect(getComputedStyle(tabs).flexDirection).toBe('column');
    settings.closest('app-dialog-container').querySelector<HTMLElement>('.buttons .button').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(header.inert || content.inert).toBeFalse();
    expect(header.querySelectorAll('.icon-button.disabled').length).toBe(0);
  });

  it('groups navigation and filter controls in Masonry, Comparison and Results at narrow and wide widths', async () => {
    const openImageGroupEditor = jasmine.createSpy('openImageGroupEditor');
    await TestBed.configureTestingModule({
      imports: [HeaderComponent, GalleryComponent],
      providers: [
        { provide: GallerySerializationService, useValue: { processData: async () => {} } },
        { provide: GalleryService, useValue: { openImageGroupEditor } }
      ]
    }).overrideComponent(GalleryComponent, { set: { template: '', imports: [] } }).compileComponents();

    const state = TestBed.inject(GalleryStateService);
    state.filterVisible = false;
    const gallery = TestBed.createComponent(GalleryComponent);
    gallery.detectChanges();
    const fixture = TestBed.createComponent(HeaderComponent);
    fixture.detectChanges();
    const header: HTMLElement = fixture.nativeElement;
    header.style.boxSizing = 'border-box';
    header.style.width = '320px';
    const visibleTitles = (section: string) => Array.from(header.querySelectorAll<HTMLElement>(`.header-${section} [title]`))
      .filter(button => button.getBoundingClientRect().width > 0).map(button => button.title);

    const regions = Array.from(header.querySelectorAll<HTMLElement>('.header-region'));
    expect(regions.length).toBe(5);
    const regionPositions = () => regions.map(region => region.getBoundingClientRect().left);
    const expectEqualRegions = () => {
      const width = regions[0].getBoundingClientRect().width;
      for (const region of regions) expect(region.getBoundingClientRect().width).toBeCloseTo(width, 1);
      expect(visibleTitles('start-center')).toEqual([]);
    };
    expectEqualRegions();
    expect(visibleTitles('center-end')).toEqual([]);
    const initialPositions = regionPositions();
    expect(visibleTitles('start')).toEqual(['Open Comparison', 'Create Image Group']);
    expect(visibleTitles('center')).toEqual(['Open Filter']);
    const right = visibleTitles('end');
    const openComparison = header.querySelector<HTMLElement>('[title="Open Comparison"]');
    const createGroup = header.querySelector<HTMLElement>('[title="Create Image Group"]');
    const openFilter = header.querySelector<HTMLElement>('[title="Open Filter"]');
    expect(openFilter.getAttribute('data-count')).toBe('0');
    const filterStyle = getComputedStyle(openFilter);
    expect(filterStyle.flexDirection).toBe('column-reverse');
    expect(filterStyle.justifyContent).toBe('center');
    expect(getComputedStyle(openFilter, '::after').position).toBe('static');
    TestBed.inject(FilterService).images.set([new GalleryImage(), new GalleryImage()]);
    fixture.detectChanges();
    expect(openFilter.getAttribute('data-count')).toBe('2');
    const largeScreen = spyOn(ScreenUtils, 'isLargeScreen').and.returnValue(false);
    state.groupEditorGroup = { id: undefined, images: [] };
    fixture.detectChanges();
    expect(openComparison.classList.contains('disabled')).toBeTrue();
    expect(createGroup.classList.contains('disabled')).toBeTrue();
    createGroup.click();
    expect(openImageGroupEditor).not.toHaveBeenCalled();
    openComparison.click();
    expect(state.viewMode).toBe('masonry');
    expect(openFilter.classList.contains('disabled')).toBeTrue();
    openFilter.click();
    expect(state.filterVisible).toBeFalse();
    largeScreen.and.returnValue(true);
    fixture.detectChanges();
    expect(openFilter.classList.contains('disabled')).toBeFalse();
    largeScreen.and.returnValue(false);
    state.groupEditorGroup = null;
    fixture.detectChanges();
    expect(openComparison.classList.contains('disabled')).toBeFalse();
    expect(createGroup.classList.contains('disabled')).toBeFalse();
    createGroup.click();
    expect(openImageGroupEditor).toHaveBeenCalledTimes(1);
    openFilter.click();
    expect(state.filterVisible).toBeTrue();
    fixture.detectChanges();
    header.querySelector<HTMLElement>('[title="Close Filter"]').click();
    fixture.detectChanges();
    header.querySelector<HTMLElement>('[title="Open Comparison"]').click();
    fixture.detectChanges();
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    expect(regionPositions()).toEqual(initialPositions);
    expect(visibleTitles('start')).toEqual(['Back to Gallery', 'Open Ranking', 'Consistency Checks Only']);
    expect(visibleTitles('center')).toEqual([]);
    expect(visibleTitles('end')).toEqual(right);
    const settings = TestBed.inject(ApplicationService).getRegisteredModuleSettings().find(module => module.id === 'comparison-settings');
    expect(settings.items.map(item => item.id)).toEqual(jasmine.arrayContaining(['show-comparison-relations', 'show-comparison-progress']));

    header.style.width = '800px';
    expectEqualRegions();
    expect(visibleTitles('center')).toEqual([]);
    expect(visibleTitles('center-end')).toEqual(['Show Comparison Progress', 'Show Comparison Relations']);
    header.querySelector<HTMLElement>('[title="Open Ranking"]').click();
    fixture.detectChanges();
    expect(visibleTitles('start')).toEqual(['Back to Comparison']);
    expect(visibleTitles('center')).toEqual([]);
    expect(visibleTitles('end')).toEqual(right);

    const app = TestBed.inject(ApplicationService);
    app.addHeaderButton('end', { id: 'open-settings', tooltip: 'Other screen settings', classes: 'fa-gear' });
    gallery.destroy();
    fixture.detectChanges();
    expect(Object.values(app.header()).flat().map(action => action.id)).toEqual(['open-settings']);
    expect(visibleTitles('end')).toEqual(['Other screen settings']);
  });

  it('keeps the Masonry filter hidden and inactive throughout Comparison and Results', async () => {
    await TestBed.configureTestingModule({
      imports: [HeaderComponent, GalleryComponent],
      providers: [
        { provide: GallerySerializationService, useValue: { processData: async () => {}, save: () => {} } },
        { provide: GalleryService, useValue: {} }
      ]
    }).overrideComponent(GalleryComponent, { set: { imports: [FilterComponent, ImageTournamentComponent, ImageTournamentLongestChainComponent], schemas: [NO_ERRORS_SCHEMA] } }).compileComponents();
    const state = TestBed.inject(GalleryStateService);
    const desktop = ScreenUtils.isLargeScreen();
    state.filterVisible = desktop;
    const gallery = TestBed.createComponent(GalleryComponent);
    const header = TestBed.createComponent(HeaderComponent);
    document.body.append(gallery.nativeElement);
    const render = () => { gallery.detectChanges(); header.detectChanges(); };
    render();
    await gallery.whenStable();
    render();
    const action = (selector: string): HTMLElement => header.nativeElement.querySelector(selector);
    const panel: HTMLElement = gallery.nativeElement.querySelector('app-filter');
    const filters = TestBed.inject(FilterService);
    const thumbnailLink = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const image = (id: string, heart: boolean) => Object.assign(new GalleryImage(), { id, heart, mimeType: 'image/jpeg', thumbnailLink });
    const favorite = image('favorite', true);
    const other = image('other', false);
    const ranked = image('ranked', false);
    state.images.push(favorite, other, ranked);
    state.sortState = {
      rankedImageIds: ['image:ranked'], pendingImageIds: ['image:favorite'],
      activeInsertion: { imageId: 'image:other', low: 0, high: 1 }
    };
    filters.updateFilters();
    const findResults = () => gallery.debugElement.query(By.directive(ImageTournamentLongestChainComponent));
    expect(findResults()).toBeNull();
    const initialWidth = panel.getBoundingClientRect().width;
    if (desktop) expect(initialWidth).toBeGreaterThan(0);
    state.settings.showComparisonProgress = true;
    action('[title="Open Comparison"]').click();
    render();
    expect(findResults()).toBeNull();
    const placement = (title: string) => action(`.header-start-center [title="${title}"]`);
    const restart = placement('Restart Image Comparisons');
    const skip = placement('Skip Image');
    expect(restart.nextElementSibling).toBe(skip);
    const headerElement: HTMLElement = header.nativeElement;
    const centerX = (first: HTMLElement, last = first) =>
      (first.getBoundingClientRect().left + last.getBoundingClientRect().right) / 2;
    headerElement.style.width = '800px';
    let bounds = headerElement.getBoundingClientRect();
    expect(centerX(restart, skip)).toBeCloseTo(bounds.left + bounds.width / 4, 1);
    expect(action('.fa-filter')).toBeNull();
    expect(centerX(action('[title="Hide Comparison Progress"]'), action('[title="Show Comparison Relations"]')))
      .toBeCloseTo(bounds.left + 3 * bounds.width / 4, 1);
    headerElement.style.width = '320px';
    const visible = Array.from(headerElement.querySelectorAll<HTMLElement>('.header-region > .icon-button'),
      button => button.getBoundingClientRect()).filter(rect => rect.width > 0);
    visible.forEach((rect, index) => {
      expect(rect.top).toBeCloseTo(visible[0].top, 1);
      if (index) expect(rect.left).toBeGreaterThanOrEqual(visible[index - 1].right - 0.1);
    });
    headerElement.scrollLeft = headerElement.scrollWidth;
    expect(action('[title="Open Settings"]').getBoundingClientRect().right)
      .toBeLessThanOrEqual(headerElement.getBoundingClientRect().right + 1);
    restart.click();
    skip.click();
    render();
    expect(state.imageSort.activeInsertion.imageId).toBe('image:favorite');
    skip.click();
    render();
    expect(state.imageSort.activeInsertion.imageId).toBe('image:other');
    headerElement.style.removeProperty('width');
    action('[title="Consistency Checks Only"]').click();
    render();
    expect(placement('Skip Image')).toBeNull();
    expect(action('.fa-bars-progress')).toBeNull();
    expect(gallery.nativeElement.querySelector('.progress-remaining')).toBeNull();
    action('[title="Resume Ranking"]').click();
    render();
    expect(action('[title="Hide Comparison Progress"]')).toBeTruthy();
    expect(gallery.nativeElement.querySelector('.progress-remaining')).toBeTruthy();
    if (desktop) {
      expect(panel.getBoundingClientRect().width).toBe(0);
      expect(panel.getAnimations().length).toBe(0);
    }
    const comparisonViews: HTMLElement = gallery.nativeElement.querySelector('.comparison-views');
    expect(panel.inert).toBeTrue();
    expect(comparisonViews.inert).toBeFalse();
    filters.favoritesFilter.state = 1;
    filters.updateFilters();
    render();
    expect(filters.images()).toEqual([favorite]);
    expect(state.imageSort.currentComparisonIds).toEqual(['image:other', 'image:ranked']);
    action('[title="Open Ranking"]').click();
    render();
    const results = findResults().componentInstance;
    expect(placement('Restart Image Comparisons')).toBeNull();
    expect(action('.fa-filter')).toBeNull();
    expect(panel.inert).toBeTrue();
    expect(gallery.nativeElement.querySelectorAll('.longest-chain .chain-image').length).toBe(1);
    expect(action('[title="Back to Comparison"]')).toBeTruthy();
    action('[title="Back to Comparison"]').click();
    render();
    expect(findResults().componentInstance).toBe(results);
    action('[title="Back to Gallery"]').click();
    render();
    expect(filters.images()).toEqual([favorite]);
    expect(panel.inert).toBe(!desktop);
    if (desktop) {
      expect(panel.getBoundingClientRect().width).toBe(initialWidth);
      state.fullscreenImage.set(new GalleryImage());
      render();
      expect(panel.inert).toBeTrue();
      state.fullscreenImage.set(null);
      render();
      expect(panel.inert).toBeFalse();
    }
  });

  for (const checking of [false, true]) {
    it(`queues reranks without leaving Results during ${checking ? 'consistency checks' : 'regular comparison'}`, async () => {
      const save = jasmine.createSpy('save');
      await TestBed.configureTestingModule({
        imports: [GalleryComponent, HeaderComponent],
        providers: [
          { provide: GallerySerializationService, useValue: { async processData() {}, save } },
          { provide: GalleryGoogleDriveService, useValue: {} },
          { provide: GalleryService, useValue: {} }
        ]
      }).compileComponents();
      const gallery = TestBed.createComponent(GalleryComponent);
      const header = TestBed.createComponent(HeaderComponent);
      const state = TestBed.inject(GalleryStateService);
      const render = () => { gallery.detectChanges(); header.detectChanges(); };
      const click = (title: string) => {
        header.nativeElement.querySelector(`[title="${title}"]`).click();
        render();
      };
      render();
      await gallery.whenStable();
      const images = ['first', 'match', 'other', 'last', 'active'].map(id => Object.assign(new GalleryImage(), {
        id, mimeType: 'image/jpeg', heart: id === 'match', tags: [],
        thumbnailLink: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
      }));
      const group = { id: 'pair', images: images.slice(0, 2) };
      group.images.forEach(image => image.group = group);
      state.images.push(...images);
      state.imageGroups.push(group);
      state.sortState = {
        rankedImageIds: ['group:pair', 'image:other', 'image:last'], pendingImageIds: [],
        activeInsertion: { imageId: 'image:active', low: 1, high: 2 }
      };
      const filter = TestBed.inject(FilterService);
      filter.favoritesFilter.state = 1;
      filter.updateFilters();
      expect(filter.images()).toEqual([images[1]]);
      render();
      click('Open Comparison');
      if (checking) click('Consistency Checks Only');
      expect(header.nativeElement.querySelector('.fa-filter')).toBeNull();
      click('Open Ranking');
      const tournament: ImageTournamentComponent = gallery.debugElement.query(By.directive(ImageTournamentComponent)).componentInstance;
      expect(tournament['isConsistencyCheckActive']).toBe(checking);
      const row: HTMLElement = gallery.nativeElement.querySelector('.longest-chain');
      expect(row.children.length).toBe(3);
      save.calls.reset();
      row.querySelector<HTMLButtonElement>('[title="Rerank Next"]').click();
      render();

      expect(header.nativeElement.querySelector('[title="Back to Comparison"]')).toBeTruthy();
      expect(tournament.consistencyChecksOnly).toBe(checking);
      expect(tournament['isConsistencyCheckActive']).toBe(checking);
      expect(filter.favoritesFilter.state).toBe(1);
      expect(state.sortState).toEqual({
        rankedImageIds: ['image:other', 'image:last'], pendingImageIds: ['group:pair'],
        activeInsertion: { imageId: 'image:active', low: 0, high: 1 }
      });
      expect(save).toHaveBeenCalledOnceWith(true);
      row.querySelector<HTMLButtonElement>('[title="Rerank Next"]').click();
      render();
      expect(row.children.length).toBe(1);
      expect(state.sortState.pendingImageIds).toEqual(['image:other', 'group:pair']);
      click('Back to Comparison');
      expect(tournament.consistencyChecksOnly).toBe(checking);
      expect(state.sortState.rankedImageIds).toEqual(['image:active', 'image:last']);
      expect(state.imageSort.currentComparisonIds).toEqual(['image:other', 'image:last']);
      expect(state.sortState.pendingImageIds).toEqual(['group:pair']);
    });
  }

  it('searches both relation columns independently of Results and keeps comparison bounds', async () => {
    TestBed.configureTestingModule({
      imports: [GalleryComponent, HeaderComponent],
      providers: [
        { provide: GallerySerializationService, useValue: { async processData() {}, save() {} } },
        { provide: GalleryGoogleDriveService, useValue: {} },
        { provide: GalleryService, useValue: {} }
      ]
    });
    const state = TestBed.inject(GalleryStateService);
    const gallery = TestBed.createComponent(GalleryComponent);
    const header = TestBed.createComponent(HeaderComponent);
    const bar: HTMLElement = header.nativeElement;
    const root: HTMLElement = gallery.nativeElement;
    const render = () => { gallery.detectChanges(); header.detectChanges(); };
    const action = (title: string) => bar.querySelector<HTMLElement>(`[title="${title}"]`);
    const click = (title: string) => { action(title).click(); render(); };
    const input = () => bar.querySelector<HTMLInputElement>('[aria-label="Filter relations by tags"]');
    render();
    await gallery.whenStable();
    const forest = Object.assign(new Tag(), { id: 'forest', name: 'Forest', children: [] });
    const fog = Object.assign(new Tag(), { id: 'foggy', name: 'Foggy', children: [] });
    TestBed.inject(TagService).tags.push(forest, fog);
    const files = Array.from({ length: 11 }, (_, i) => Object.assign(new GalleryImage(), {
      id: String(i), name: 'Photo ' + i, mimeType: 'image/jpeg', aspectRatio: 1,
      tags: [0, 5, 8, 10].includes(i) ? [forest, fog] : [forest],
      thumbnailLink: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
    }));
    const group = { id: 'pair', images: [files[2], files[10]] };
    group.images.forEach(member => member.group = group);
    state.imageGroups.push(group);
    state.images.push(...files);
    const ranked = files.slice(0, 9).map(file => file.group ? 'group:pair' : 'image:' + file.id);
    state.sortState = { rankedImageIds: ranked, pendingImageIds: [], activeInsertion: { imageId: 'image:9', low: 2, high: 7 } };
    render();
    click('Open Comparison');
    bar.style.width = '900px';
    click('Show Comparison Relations');
    const toggle = action('Hide Comparison Relations');
    expect(toggle.nextElementSibling.contains(input())).toBeTrue();
    const winners = () => root.querySelectorAll<HTMLElement>('.winners-column .side-image');
    const losers = () => root.querySelectorAll<HTMLElement>('.losers-column .side-image');
    expect(winners().length).toBe(4);
    expect(losers().length).toBe(4);
    for (const width of [320, 390, 425, 480, 560, 588, 680, 770, 800, 900, 1440]) {
      bar.style.width = width + 'px';
      const box = input().getBoundingClientRect();
      expect(box.width).withContext(String(width)).toBeGreaterThan(90);
      expect(box.left).toBeGreaterThanOrEqual(toggle.getBoundingClientRect().right);
      expect(box.right).toBeLessThanOrEqual(bar.querySelector('.header-end i').getBoundingClientRect().left);
      expect(bar.scrollWidth).withContext(String(width)).toBeLessThanOrEqual(bar.clientWidth);
      if (width >= 588) {
        const restart = action('Restart Image Comparisons').getBoundingClientRect();
        const skip = action('Skip Image').getBoundingClientRect();
        const progress = bar.querySelector('.fa-bars-progress').getBoundingClientRect();
        const bounds = bar.getBoundingClientRect();
        expect((restart.left + skip.right) / 2).withContext(String(width))
          .toBeCloseTo(bounds.left + bounds.width * 0.25, 1);
        expect(restart.left).toBeGreaterThanOrEqual(action('Consistency Checks Only').getBoundingClientRect().right);
        expect((progress.left + box.right) / 2).withContext(String(width))
          .toBeCloseTo(bounds.left + bounds.width * 0.75, 1);
      }
    }

    input().value = 'FOG  for';
    input().dispatchEvent(new Event('input'));
    render();
    expect(state.imageSort.currentComparisonIds).toEqual(['image:9', 'image:4']);
    for (const column of [winners(), losers()]) {
      expect(column.length).toBe(2);
      expect(column[0].classList).not.toContain('unavailable');
      expect(column[1].classList).toContain('unavailable');
    }
    winners()[1].click();
    render();
    expect(state.imageSort.currentComparisonIds).toEqual(['image:9', 'image:4']);
    winners()[0].click();
    render();
    const tournament = gallery.debugElement.query(By.directive(ImageTournamentComponent)).componentInstance;
    expect(tournament.comparison[1]).toBe(files[10]);
    click('Open Ranking');
    expect(input()).toBeNull();
    expect(root.querySelectorAll('.chain-image').length).toBe(9);
    click('Back to Comparison');
    expect(input().value).toBe('FOG  for');
    click('Clear search');
    expect(input().value).toBe('');
    expect(winners().length).toBe(2);
    expect(losers().length).toBe(6);
    click('Consistency Checks Only');
    expect(input()).toBeNull();
    click('Resume Ranking');
    click('Hide Comparison Relations');
    expect(input()).toBeNull();
  });

  it('filters only Results, refreshes tags after fullscreen and clears them on exit', async () => {
    TestBed.configureTestingModule({
      imports: [GalleryComponent, HeaderComponent],
      providers: [
        { provide: GallerySerializationService, useValue: { async processData() {}, save() {} } },
        { provide: GalleryGoogleDriveService, useValue: {} },
        { provide: GalleryService, useValue: {} }
      ]
    });
    const state = TestBed.inject(GalleryStateService);
    const gallery = TestBed.createComponent(GalleryComponent);
    const header = TestBed.createComponent(HeaderComponent);
    const bar: HTMLElement = header.nativeElement;
    const results: HTMLElement = gallery.nativeElement;
    const render = () => { gallery.detectChanges(); header.detectChanges(); };
    const click = (title: string) => { bar.querySelector<HTMLElement>(`[title="${title}"]`).click(); render(); };
    render();
    await gallery.whenStable();
    const tag = (name: string, children: Tag[] = [], group = false) =>
      Object.assign(new Tag(), { name, id: name, children, group });
    const beach = tag('Beach Sunset'), wear = tag('Beachwear'), sun = tag('Sunny');
    const beatrice = tag('Beatrice'), beard = tag('Blackbeard');
    const outdoors = tag('Outdoors', [beach], true);
    const places = tag('Places', [outdoors], true);
    const summer = tag('Summer', [wear, sun]);
    TestBed.inject(TagService).tags.push(beach, wear, sun, beatrice, beard, outdoors, places, summer);
    const files = [[beach], [wear, sun], [beatrice], [beard], [sun], []].map((tags, i) => Object.assign(new GalleryImage(), {
      id: String(i), name: 'Photo ' + i, tags, mimeType: 'image/jpeg', aspectRatio: 1,
      thumbnailLink: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
    }));
    state.images.push(...files);
    state.sortState = { rankedImageIds: files.map(file => 'image:' + file.id), pendingImageIds: [], activeInsertion: null };
    render();
    click('Open Comparison');
    const search = () => bar.querySelector<HTMLInputElement>('.header-center input[type="search"]');
    expect(search()).toBeNull();
    click('Open Ranking');
    expect(search().placeholder).toBe('Search tags');
    const clear = () => bar.querySelector<HTMLButtonElement>('[aria-label="Clear search"]');
    expect(clear()).toBeNull();
    const height = bar.clientHeight;
    const names = () => Array.from(results.querySelectorAll('.chain-image'), el => el.getAttribute('aria-label'));
    const type = (query: string) => {
      search().value = query;
      search().dispatchEvent(new Event('input'));
      render();
    };
    type('BeA');
    expect(names()).toEqual(['Photo 0', 'Photo 1', 'Photo 2', 'Photo 3']);
    type('  sun   bea ');
    expect(names()).toEqual(['Photo 0', 'Photo 1']);
    type('plac');
    expect(names()).toEqual(['Photo 0']);
    type('summ');
    expect(names()).toEqual(['Photo 1', 'Photo 4']);
    type('wear sun');
    expect(names()).toEqual(['Photo 1']);
    for (const width of [320, 900]) {
      bar.style.width = width + 'px';
      const rect = search().getBoundingClientRect();
      expect(bar.clientHeight).toBe(height);
      expect(bar.scrollWidth).toBeLessThanOrEqual(bar.clientWidth);
      expect(rect.left + rect.width / 2).toBeCloseTo(bar.getBoundingClientRect().left + width / 2, 0);
      expect(rect.width).toBeGreaterThan(100);
      const button = clear().getBoundingClientRect();
      expect(button.right).toBeCloseTo(rect.right, 0);
      expect(parseFloat(getComputedStyle(search()).paddingInlineEnd)).toBeGreaterThanOrEqual(button.width);
      expect(rect.right).toBeLessThanOrEqual(bar.querySelector('.header-end i').getBoundingClientRect().left);
    }
    results.querySelector<HTMLElement>('.chain-image').click();
    render();
    expect(state.fullscreenImage()).toBe(files[1]);
    expect(search()).toBeNull();
    files[1].tags.pop();
    click('Close Fullscreen');
    expect(search().value).toBe('wear sun');
    expect(results.querySelector('.chain-empty').textContent).toContain('No matching images');
    clear().click();
    render();
    expect(search().value).toBe('');
    expect(document.activeElement).toBe(search());
    expect(clear()).toBeNull();
    expect(names()).toEqual(files.map(file => file.name));
    type('   ');
    expect(names()).toEqual(files.map(file => file.name));
    type('wear');
    expect(names()).toEqual(['Photo 1']);
    click('Back to Comparison');
    click('Open Ranking');
    expect(search().value).toBe('');
    expect(names()).toEqual(files.map(file => file.name));
  });

  it('preserves a scrolled Masonry grid across Comparison and Results', async () => {
    await TestBed.configureTestingModule({
      imports: [GalleryComponent, HeaderComponent],
      providers: [
        { provide: GallerySerializationService, useValue: { processData: async () => {}, save: () => {} } },
        { provide: GalleryGoogleDriveService, useValue: {} },
        { provide: GalleryService, useValue: {} }
      ]
    }).compileComponents();
    const state = TestBed.inject(GalleryStateService);
    state.filterVisible = ScreenUtils.isLargeScreen();
    const filters = TestBed.inject(FilterService);
    state.images.push(...Array.from({ length: 60 }, (_, index) => Object.assign(new GalleryImage(), {
      id: String(index), aspectRatio: 1 + (index % 3) / 2, mimeType: 'image/jpeg',
      thumbnailLink: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
    })));
    const gallery = TestBed.createComponent(GalleryComponent);
    const header = TestBed.createComponent(HeaderComponent);
    const host: HTMLElement = gallery.nativeElement;
    document.body.append(host);
    host.style.cssText = 'width:100vw;height:480px';
    const render = () => { gallery.detectChanges(); header.detectChanges(); };
    render();
    await gallery.whenStable();
    filters.updateFilters();
    render();

    const scroller = host.querySelector<HTMLElement>('.masonry-scroll-container');
    scroller.scrollTop = 200;
    expect(scroller.scrollTop).toBe(200);
    const width = scroller.clientWidth;
    const brick = host.querySelectorAll<HTMLElement>('.masonry-brick')[8];
    const rect = brick.getBoundingClientRect();
    const expectGridInPlace = () => {
      expect(scroller.clientWidth).toBe(width);
      expect(scroller.scrollTop).toBe(200);
      expect(brick.getBoundingClientRect().left).toBe(rect.left);
      expect(brick.getBoundingClientRect().top).toBe(rect.top);
    };
    const action = (selector: string): HTMLElement => header.nativeElement.querySelector(selector);
    state.sortState = {
      rankedImageIds: state.images.slice(0, 20).map(image => 'image:' + image.id),
      pendingImageIds: [],
      activeInsertion: { imageId: 'image:20', low: 0, high: 20 }
    };
    action('[title="Open Comparison"]').click();
    render();
    expectGridInPlace();
    const comparison = host.querySelector<HTMLElement>('app-image-tournament');
    expect(comparison.clientWidth).toBe(host.clientWidth);
    const tournament: ImageTournamentComponent = gallery.debugElement.query(By.directive(ImageTournamentComponent)).componentInstance;
    const rankedId = state.imageSort.rankedImageIds[0];
    const scrollTo = spyOn(ImageTournamentLongestChainComponent.prototype, 'scrollToSubject').and.callThrough();
    const opponentId = state.imageSort.currentComparisonIds[1];
    action('[title="Open Ranking"]').click();
    render();
    expect(scrollTo).toHaveBeenCalledOnceWith(opponentId);
    const row = host.querySelector<HTMLElement>('.longest-chain');
    const opponent = row.children[state.imageSort.rankedImageIds.indexOf(opponentId)].getBoundingClientRect();
    const horizontal = !!host.querySelector('.rank-navigator');
    const viewport = (horizontal ? row : row.parentElement).getBoundingClientRect();
    const offset = horizontal ? opponent.left - viewport.left + (opponent.width - viewport.width) / 2 :
      opponent.top - viewport.top + (opponent.height - viewport.height) / 2;
    expect(Math.abs(offset)).toBeLessThan(1.5);
    action('[title="Back to Comparison"]').click();
    render();
    scrollTo.calls.reset();
    tournament.showInRanking.emit(rankedId);
    render();
    await gallery.whenStable();
    expect(scrollTo).toHaveBeenCalledOnceWith(rankedId);
    expect(host.querySelector('.longest-chain .chain-image')).toBeTruthy();
    action('[title="Back to Comparison"]').click();
    render();
    expectGridInPlace();
    expect(comparison.clientWidth).toBe(host.clientWidth);
    expect(host.querySelector<HTMLElement>('app-filter').inert).toBeTrue();
    action('[title="Back to Gallery"]').click();
    render();
    expectGridInPlace();
    expect(action('[title="Close Filter"]')).toBeNull();
  });
});
