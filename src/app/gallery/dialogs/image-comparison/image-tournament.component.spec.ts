import { Component, EventEmitter, signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ImageComponent } from 'src/app/shared/components/image/image.component';
import { DialogService } from '../../../shared/services/dialog.service';
import { GalleryImage } from '../../models/gallery-image.class';
import { Tag } from '../../models/tag.class';
import { GallerySerializationService } from '../../services/gallery-serialization.service';
import { GalleryStateService } from '../../services/gallery-state.service';
import { ImageTournamentComponent } from './image-tournament.component';
import { BinaryInsertionSort } from '../../../shared/classes/binary-insertion-sort.class';
import { GallerySortUtils } from '../../utils/gallery-sort.utils';
import { ImageRankingRowComponent } from './image-ranking-row.component';
import { GalleryFeatures } from '../../constants/gallery-features';

it('allows a vote after returning to a decoded group image while another is loading', fakeAsync(() => {
  TestBed.configureTestingModule({
    imports: [ImageTournamentComponent],
    providers: [{ provide: GallerySerializationService, useValue: { save() {} } }]
  });
  const state = TestBed.inject(GalleryStateService);
  state.viewMode = 'tournament';
  const source = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>';
  const [first, slow, opponent] = ['first', 'slow', 'opponent'].map(id => Object.assign(new GalleryImage(), {
    id, size: 100, mimeType: 'image/png', aspectRatio: 1, imageMediaMetadata: { width: 20, height: 20 },
    contentLink: source + '#' + id, thumbnailLink: source + '#' + id
  }));
  const group = { id: 'pair', images: [first, slow] };
  first.group = slow.group = group;
  state.images.push(first, slow, opponent);
  state.imageGroups.push(group);
  state.imageSort.start(['image:opponent', 'group:pair'], {
    rankedImageIds: ['image:opponent'], pendingImageIds: [], activeInsertion: { imageId: 'group:pair', low: 0, high: 1 }
  });
  let finishSlow: () => void;
  spyOn(HTMLImageElement.prototype, 'decode').and.callFake(function (this: HTMLImageElement) {
    return this.src === slow.contentLink ? new Promise<void>(resolve => finishSlow = resolve) : Promise.resolve();
  });
  const fixture = TestBed.createComponent(ImageTournamentComponent);
  const root: HTMLElement = fixture.nativeElement;
  const render = () => { fixture.detectChanges(); tick(100); fixture.detectChanges(); };
  render();
  const vote = root.querySelector<HTMLButtonElement>('.mobile-comparison-choice');
  expect(vote.disabled).toBeFalse();
  root.querySelector<HTMLElement>('[title="Next Group Image"]').click();
  render();
  expect(vote.disabled).toBeTrue();
  root.querySelector<HTMLElement>('[title="Previous Group Image"]').click();
  render();
  finishSlow();
  render();
  expect(root.querySelector('.comparison-column img.visible').getAttribute('src')).toBe(first.contentLink);
  expect(vote.disabled).toBeFalse();
  vote.click();
  expect(state.imageSort.rankedImageIds).toEqual(['group:pair', 'image:opponent']);
}));

@Component({
  selector: 'app-image',
  template: '',
  inputs: ['src', 'placeholderSrc', 'sourceWidth', 'sourceHeight'],
  outputs: ['imageDisplayed']
})
class TestImageComponent {
  public readonly imageDisplayed = new EventEmitter<string>();
}

describe('ImageTournamentComponent ranked-row integration', () => {
  let fixture: ComponentFixture<ImageTournamentComponent>;
  let component: ImageTournamentComponent;
  let state: GalleryStateService;
  let sort: BinaryInsertionSort;
  let save: jasmine.Spy;
  let widthDescriptor: PropertyDescriptor;
  let rankedColumnPlacementEnabled: boolean;

  function setWidth(width: number): void {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
    window.dispatchEvent(new Event('resize'));
  }

  beforeEach(async () => {
    rankedColumnPlacementEnabled = GalleryFeatures.rankedColumnPlacement;
    GalleryFeatures.rankedColumnPlacement = true;
    widthDescriptor = Object.getOwnPropertyDescriptor(window, 'innerWidth');
    setWidth(1280);
    const contentLink = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
    const images = Array.from({ length: 12 }, (_, index) => Object.assign(new GalleryImage(), {
      id: `${index}`, name: `${index}.jpg`, mimeType: 'image/jpeg', contentLink, thumbnailLink: contentLink
    }));
    const ids = images.map(image => GallerySortUtils.getSortSubjectId(image));
    sort = new BinaryInsertionSort();
    sort.start(ids, {
      rankedImageIds: ids.slice(0, 10), pendingImageIds: [ids[11]],
      activeInsertion: { imageId: ids[10], low: 1, high: 2 }
    });
    save = jasmine.createSpy('save');
    state = {
      settings: { showComparisonRelations: true, showComparisonProgress: true, useRankedRow: false },
      images, imageGroups: [], imageSort: sort, sortState: sort.getState(), fullscreenImage: signal(null)
    } as unknown as GalleryStateService;
    await TestBed.configureTestingModule({
      imports: [ImageTournamentComponent],
      providers: [
        { provide: DialogService, useValue: {} },
        { provide: GallerySerializationService, useValue: { save } },
        { provide: GalleryStateService, useValue: state }
      ]
    }).overrideComponent(ImageTournamentComponent, {
      remove: { imports: [ImageComponent] }, add: { imports: [TestImageComponent] }
    }).overrideComponent(ImageRankingRowComponent, {
      remove: { imports: [ImageComponent] }, add: { imports: [TestImageComponent] }
    }).compileComponents();
    fixture = TestBed.createComponent(ImageTournamentComponent);
    component = fixture.componentInstance;
    Object.assign(fixture.nativeElement.style, { width: '1280px', height: '720px' });
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    GalleryFeatures.rankedColumnPlacement = rankedColumnPlacementEnabled;
    Object.defineProperty(window, 'innerWidth', widthDescriptor);
  });

  it('excludes GIFs, videos and mixed groups when resuming comparison', () => {
    const file = (id: string, mimeType = 'image/jpeg') =>
      Object.assign(new GalleryImage(), { id, mimeType, thumbnailLink: id });
    state.imageGroups.push(
      { id: 'photos', images: [file('a'), file('b')] },
      { id: 'with-gif', images: [file('c'), file('animation', 'image/gif')] },
      { id: 'with-video', images: [file('clip', 'video/mp4'), file('d')] },
      { id: 'empty', images: [] }
    );
    state.images.length = 0;
    state.images.push(file('photo'), file('gif', 'image/gif'), file('video', 'video/mp4'),
      ...state.imageGroups.flatMap(group => group.images));
    state.sortState = {
      rankedImageIds: ['group:photos', 'group:with-video'],
      pendingImageIds: ['image:video', 'group:with-gif', 'image:photo'],
      activeInsertion: { imageId: 'image:gif', low: 0, high: 2 }
    };

    component.onEnterTournament();

    expect(sort.currentComparisonIds).toEqual(['image:photo', 'group:photos']);
    expect(sort.rankedImageIds).toEqual(['group:photos']);
    expect(sort.pendingImageIds).toEqual([]);
  });

  it('uses pairwise when ranked-column placement is unavailable despite a saved preference', () => {
    GalleryFeatures.rankedColumnPlacement = false;
    state.settings.useRankedRow = true;
    component.refreshComparisonRelations();
    fixture.detectChanges();

    expect(component.isRankedRowMode).toBeFalse();
    expect(fixture.nativeElement.querySelector('app-image-ranking-row')).toBeNull();
    expect(fixture.nativeElement.querySelector('.comparison-column')).not.toBeNull();
    expect(state.settings.useRankedRow).toBeTrue();
  });

  it('keeps a failed pair until it passes and resumes the pending comparison on exit', async () => {
    const before = sort.getState();
    const pendingPair = sort.currentComparisonIds;
    const warning = jasmine.createSpy('createConfirmation').and.resolveTo(false);
    Object.assign(TestBed.inject(DialogService), { createConfirmation: warning });
    const navigate = jasmine.createSpy('showInRanking');
    component.showInRanking.subscribe(navigate);
    component.toggleConsistencyChecksOnly();
    const view = component as any;
    for (const chooseHigher of [false, true]) {
      const check = view.consistencyCheck;
      const winner = view.comparison.find((image: GalleryImage) =>
        (GallerySortUtils.getSortSubjectId(image) === check.higherRankedSubjectId) === chooseHigher);
      view.comparisonImagesReady = [true, true];
      await view.onImageClick(winner);
      expect(view.consistencyCheck).toBeTruthy();
      if (chooseHigher) expect(view.consistencyCheck).not.toBe(check);
      else expect(view.consistencyCheck).toBe(check);
    }
    expect(warning).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    component.toggleConsistencyChecksOnly();
    expect(view.comparison.map((image: GalleryImage) => GallerySortUtils.getSortSubjectId(image))).toEqual(pendingPair);
    expect(sort.getState()).toEqual(before);
    expect(save).not.toHaveBeenCalled();
  });

  it('removes the check images on exit and renders the pending ranking pair on re-entry', () => {
    const pendingPair = sort.currentComparisonIds;
    component.toggleConsistencyChecksOnly();
    fixture.detectChanges();
    expect(component['isConsistencyCheckActive']).toBeTrue();
    const checkImage = fixture.nativeElement.querySelector('.comparison-column app-image');
    expect(checkImage).toBeTruthy();

    state.viewMode = 'masonry';
    component.onLeaveTournament();
    component.refreshComparisonRelations();
    fixture.detectChanges();
    expect(component.consistencyChecksOnly).toBeFalse();
    expect(component['isConsistencyCheckActive']).toBeFalse();
    expect(fixture.nativeElement.querySelector('.comparison-column app-image')).toBeNull();

    state.viewMode = 'tournament';
    component.onEnterTournament();
    fixture.detectChanges();
    expect(fixture.nativeElement.contains(checkImage)).toBeFalse();
    expect(component['comparison'].map(image => GallerySortUtils.getSortSubjectId(image))).toEqual(pendingPair);
  });

  it('waits for two ranked images instead of offering a pending comparison in checks-only mode', () => {
    const ids = state.images.map(image => GallerySortUtils.getSortSubjectId(image));
    sort.start(ids, { rankedImageIds: ids.slice(0, 1), pendingImageIds: ids.slice(1), activeInsertion: null });
    component.toggleConsistencyChecksOnly();
    fixture.detectChanges();
    expect(sort.currentComparisonIds).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.comparison-empty').textContent).toContain('Rank at least two images');
  });

  function startRankedPair(first: number, second: number): void {
    const rankedImageIds = ['image:' + first, 'image:' + second];
    sort.start(rankedImageIds, { rankedImageIds, pendingImageIds: [], activeInsertion: null });
    component.toggleConsistencyChecksOnly();
    fixture.detectChanges();
  }

  it('accepts the previously lower-ranked image after the user corrects the order in Results', async () => {
    const warning = jasmine.createSpy('createConfirmation').and.resolveTo(true);
    Object.assign(TestBed.inject(DialogService), { createConfirmation: warning });
    const navigate = jasmine.createSpy('showInRanking');
    component.showInRanking.subscribe(navigate);
    startRankedPair(1, 2);
    const view = component as any;
    const check = view.consistencyCheck;
    const pair = [...view.comparison];
    expect(component.resultsFocusSubjectId).toBe('image:2');
    view.comparisonImagesReady = [true, true];
    await view.onImageClick(state.images[2]);
    expect(navigate).toHaveBeenCalledOnceWith('image:2');
    expect(warning).toHaveBeenCalledTimes(1);

    sort.swapRankedImages('image:2', 'image:1');
    fixture.detectChanges();
    expect(component.resultsFocusSubjectId).toBe('image:1');
    expect(view.comparison).toEqual(pair);
    expect(view.consistencyCheck).toBe(check);
    await view.onImageClick(state.images[2]);
    expect(warning).toHaveBeenCalledTimes(1);
    expect(view.consistencyCheck).not.toBe(check);
  });

  it('keeps the active group member when refreshing comparison relations', () => {
    const [first, second] = state.images.slice(10);
    const group = { id: 'pair', images: [first, second] };
    first.group = second.group = group;
    state.imageGroups.push(group);
    const rankedImageIds = [...sort.rankedImageIds];
    const activeInsertion = { imageId: 'group:pair', low: 1, high: 2 };
    sort.start([...rankedImageIds, activeInsertion.imageId], { rankedImageIds, activeInsertion, pendingImageIds: [] });
    fixture.detectChanges();

    const view = component as any;
    fixture.nativeElement.querySelector('[title="Next Group Image"]').click();
    component.refreshComparisonRelations();
    expect(view.comparison[0]).toBe(second);
    expect(sort.activeInsertion).toEqual(activeInsertion);
  });

  it('preserves both displayed group members when the ranking changes', () => {
    const [a1, a2, b1, b2] = state.images;
    const groups = [{ id: 'a', images: [a1, a2] }, { id: 'b', images: [b1, b2] }];
    for (const group of groups) {
      state.imageGroups.push(group);
      group.images.forEach(image => image.group = group);
    }
    const rankedImageIds = groups.map(group => GallerySortUtils.groupSubjectId(group.id));
    sort.start(rankedImageIds, { rankedImageIds, pendingImageIds: [], activeInsertion: null });
    spyOn(Math, 'random').and.returnValue(0);
    component.toggleConsistencyChecksOnly();
    fixture.detectChanges();
    for (const button of fixture.nativeElement.querySelectorAll('[title="Next Group Image"]')) button.click();
    expect(component['comparison']).toEqual([a2, b2]);

    sort.swapRankedImages('group:a', 'group:b');
    fixture.detectChanges();
    expect(component['comparison']).toEqual([a2, b2]);
  });

  it('repeats the only ranked pair without changing the order', async () => {
    startRankedPair(1, 8);
    const before = sort.getState();
    const view = component as any;
    for (let answer = 0; answer < 3; answer++) {
      expect(view.comparison).toEqual(jasmine.arrayWithExactContents([state.images[1], state.images[8]]));
      view.comparisonImagesReady = [true, true];
      await view.onImageClick(state.images[1]);
    }
    expect(sort.getState()).toEqual(before);
  });

  it('rejects enabling and placement while ranked-column placement is unavailable', () => {
    GalleryFeatures.rankedColumnPlacement = false;
    const before = sort.getState();
    component.setRankedRowMode(true);
    (component as any).placeInRankedRow({ subjectId: 'image:10', index: 10 });
    fixture.detectChanges();

    expect(state.settings.useRankedRow).toBeFalse();
    expect(sort.getState()).toEqual(before);
    expect(save).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-image-ranking-row')).toBeNull();
  });

  for (const mobile of [true, false]) {
    for (const column of ['winners', 'losers']) {
      it(`changes the opponent from a ${column} thumbnail ${mobile ? 'tap on mobile' : 'left click on desktop'}`, () => {
        spyOn(window, 'matchMedia').and.returnValue({ matches: mobile } as MediaQueryList);
        component.resetActiveImage();
        fixture.detectChanges();
        save.calls.reset();
        const before = sort.getState();
        const target = column === 'winners' ? state.images[4] : state.images[6];
        const thumbnail = fixture.nativeElement.querySelector(`.${column}-column .side-image`) as HTMLImageElement;
        (component as any).comparisonImagesReady = [true, true];

        if (mobile) {
          thumbnail.dispatchEvent(new Event('touchstart'));
          thumbnail.dispatchEvent(new Event('touchend'));
        }
        thumbnail.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
        fixture.detectChanges();

        expect(sort.currentComparisonIds).toEqual(['image:10', GallerySortUtils.getSortSubjectId(target)]);
        expect((component as any).comparison[1]).toBe(target);
        expect((component as any).comparisonImagesReady).toEqual([true, false]);
        expect(state.fullscreenImage()).toBeNull();
        expect(sort.getState()).toEqual(before);
        expect(save).not.toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('.side-image-action')).toBeNull();
      });
    }
  }

  it('uses the nearest matching rank for the next vote and falls back inside the narrowed bounds', async () => {
    component.resetActiveImage();
    fixture.detectChanges();
    const tag = new Tag();
    for (const index of [0, 3, 5]) state.images[index].tags = [tag];
    fixture.componentRef.setInput('relationTagMatches', [new Set([tag])]);
    fixture.detectChanges();
    expect(sort.currentComparisonIds).toEqual(['image:10', 'image:5']);

    component['comparisonImagesReady'] = [true, true];
    await component['onImageClick'](state.images[10]);
    fixture.detectChanges();
    // The usual midpoint is 2. Rank index 3 is closer than 0.
    expect(sort.currentComparisonIds).toEqual(['image:10', 'image:3']);
    expect(component['comparison'][1]).toBe(state.images[3]);
    expect(sort.activeInsertion).toEqual({ imageId: 'image:10', low: 0, high: 5 });

    component['comparisonImagesReady'] = [true, true];
    await component['onImageClick'](state.images[3]);
    fixture.detectChanges();
    expect(sort.activeInsertion).toEqual({ imageId: 'image:10', low: 4, high: 5 });
    expect(sort.currentComparisonIds).toEqual(['image:10', 'image:4']);
  });

  it('breaks equal distances toward the higher rank and shows the matching group member', () => {
    const [first, second] = [state.images[4], state.images[11]];
    const group = { id: 'pair', images: [first, second] };
    first.group = second.group = group;
    state.imageGroups.push(group);
    const tag = new Tag();
    second.tags = state.images[6].tags = [tag];
    const rankedImageIds = state.images.slice(0, 10).map(image => GallerySortUtils.getSortSubjectId(image));
    sort.start([...rankedImageIds, 'image:10'], {
      rankedImageIds, pendingImageIds: [], activeInsertion: { imageId: 'image:10', low: 0, high: 10 }
    });
    fixture.componentRef.setInput('relationTagMatches', [new Set([tag])]);
    fixture.detectChanges();
    expect(sort.currentComparisonIds).toEqual(['image:10', 'group:pair']);
    expect(component['comparison'][1]).toBe(second);

    state.images[5].tags = [tag];
    component.resetActiveImage();
    fixture.detectChanges();
    expect(sort.currentComparisonIds).toEqual(['image:10', 'image:5']);
  });

  it('scrolls both opponent relation columns to the top after a vote', async () => {
    component.resetActiveImage();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const columns = root.querySelectorAll<HTMLElement>('.side-column');
    expect(columns.length).toBe(2);
    columns.forEach(column => {
      column.style.height = '80px';
      column.querySelectorAll<HTMLElement>('.side-image').forEach(image => image.style.minHeight = '64px');
      column.scrollTop = 40;
      expect(column.scrollTop).toBeGreaterThan(0);
    });

    component['comparisonImagesReady'] = [true, true];
    await component['onImageClick'](state.images[10]);
    fixture.detectChanges();

    expect(sort.currentComparisonIds).toEqual(['image:10', 'image:2']);
    columns.forEach(column => expect(column.scrollTop).toBe(0));
  });

  it('opens a relation thumbnail fullscreen on desktop right click without changing the opponent', () => {
    spyOn(window, 'matchMedia').and.returnValue({ matches: false } as MediaQueryList);
    component.resetActiveImage();
    fixture.detectChanges();
    const before = sort.currentComparisonIds;
    const thumbnail = fixture.nativeElement.querySelector('.losers-column .side-image') as HTMLImageElement;
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 });

    thumbnail.dispatchEvent(event);

    expect(event.defaultPrevented).toBeTrue();
    expect(state.fullscreenImage()).toBe(state.images[6]);
    expect(sort.currentComparisonIds).toEqual(before);
  });

  it('keeps a long press from also switching the opponent on the following click', fakeAsync(() => {
    component.resetActiveImage();
    fixture.detectChanges();
    const before = sort.currentComparisonIds;
    const thumbnail = fixture.nativeElement.querySelector('.winners-column .side-image') as HTMLImageElement;

    thumbnail.dispatchEvent(new Event('touchstart'));
    tick(501);
    thumbnail.dispatchEvent(new Event('touchend'));
    thumbnail.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(state.fullscreenImage()).toBe(state.images[4]);
    expect(sort.currentComparisonIds).toEqual(before);
  }));

  it('keeps pairwise as default and preserves its narrowed interval when toggling', () => {
    const before = sort.getState();
    expect(fixture.nativeElement.querySelector('.comparison-column')).not.toBeNull();
    component.setRankedRowMode(true);
    fixture.detectChanges();
    expect(state.settings.useRankedRow).toBeTrue();
    expect(fixture.nativeElement.querySelector('app-image-ranking-row')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.comparison-column')).toBeNull();
    expect(fixture.nativeElement.querySelector('.side-column')).toBeNull();
    expect(sort.getState()).toEqual(before);
    component.setRankedRowMode(false);
    fixture.detectChanges();
    expect(sort.getState()).toEqual(before);
    expect(fixture.nativeElement.querySelector('.comparison-column')).not.toBeNull();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('places anywhere, saves once, advances without a consistency check, and rejects duplicate placement', () => {
    component.setRankedRowMode(true);
    fixture.detectChanges();
    save.calls.reset();
    const placement = { subjectId: 'image:10', index: 10 };
    (component as any).placeInRankedRow(placement);
    (component as any).placeInRankedRow(placement);
    fixture.detectChanges();
    expect(sort.rankedImageIds[10]).toBe('image:10');
    expect(sort.activeInsertion.imageId).toBe('image:11');
    expect(state.sortState).toEqual(sort.getState());
    expect(save).toHaveBeenCalledOnceWith(true);
    expect((component as any).isConsistencyCheckActive).toBeFalse();
  });

  it('places a queued destination, protects the next image from a double-click, and cancels old scroll work', async () => {
    component.setRankedRowMode(true);
    fixture.detectChanges();
    save.calls.reset();
    const button = fixture.nativeElement.querySelector('.placement-button') as HTMLButtonElement;
    const scroller = fixture.nativeElement.querySelector('.ranked-scroller') as HTMLElement;
    for (let step = 0; step < 2; step++) scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true, cancelable: true }));
    expect(button.disabled).toBeFalse();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    fixture.detectChanges();
    expect(sort.rankedImageIds[7]).toBe('image:10');
    expect(sort.activeInsertion.imageId).toBe('image:11');
    expect(save).toHaveBeenCalledOnceWith(true);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    await new Promise(resolve => window.setTimeout(resolve, 600));
    fixture.detectChanges();
    expect(sort.activeInsertion.imageId).toBe('image:11');
    expect(save).toHaveBeenCalledTimes(1);
    const gap = scroller.querySelectorAll('.insertion-gap')[5].getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    expect(Math.abs(gap.top + gap.height / 2 - viewport.top - scroller.clientHeight / 2)).toBeLessThanOrEqual(1);
    expect((component as any).isConsistencyCheckActive).toBeFalse();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    fixture.detectChanges();
    expect(sort.rankedImageIds[5]).toBe('image:11');
    expect(sort.activeInsertion).toBeNull();
    expect(save).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('.comparison-empty').textContent).toContain('Ranking complete.');
  });

  it('keeps footer progress below the image and column and updates its placement marker', async () => {
    component.setRankedRowMode(true);
    fixture.detectChanges();
    await new Promise(resolve => window.setTimeout(resolve, 250));
    fixture.detectChanges();
    const footer = fixture.nativeElement.querySelector('.progress-remaining') as HTMLElement;
    const image = fixture.nativeElement.querySelector('.active-image').getBoundingClientRect();
    const column = fixture.nativeElement.querySelector('.ranked-column').getBoundingClientRect();
    expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(image.bottom);
    expect(footer.getBoundingClientRect().top).toBeGreaterThanOrEqual(column.bottom);
    expect(footer.getBoundingClientRect().width).toBe(1280);
    expect(footer.querySelector('.progress-remaining-text').textContent).toBe('10/12');
    const progress = (footer.querySelector('.progress-remaining-bar') as HTMLElement).style.width;
    const marker = footer.querySelector('.placement-point') as HTMLElement;
    expect(marker.style.left).toBe('50%');
    fixture.nativeElement.querySelector('.ranked-scroller').dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true, cancelable: true }));
    await new Promise(resolve => window.setTimeout(resolve, 500));
    fixture.detectChanges();
    expect(marker.style.left).toBe('60%');
    expect((footer.querySelector('.progress-remaining-bar') as HTMLElement).style.width).toBe(progress);
    expect(sort.activeInsertion.imageId).toBe('image:10');
  });

  it('advances directly to the next pending image after a pairwise placement', async () => {
    (component as any).comparisonImagesReady = [true, true];
    await (component as any).onImageClick(state.images[10]);
    fixture.detectChanges();
    expect(sort.rankedImageIds).toContain('image:10');
    expect((component as any).isConsistencyCheckActive).toBeFalse();
    expect(component['comparison'][0]).toBe(state.images[11]);
  });

  it('uses pairwise below desktop width while retaining the preferred mode', () => {
    component.setRankedRowMode(true);
    fixture.detectChanges();
    setWidth(799);
    fixture.detectChanges();
    expect(component.isRankedRowMode).toBeFalse();
    expect(state.settings.useRankedRow).toBeTrue();
    expect(fixture.nativeElement.querySelector('app-image-ranking-row')).toBeNull();
    setWidth(1024);
    fixture.detectChanges();
    expect(component.isRankedRowMode).toBeTrue();
    expect(fixture.nativeElement.querySelector('app-image-ranking-row')).not.toBeNull();
  });

  it('refreshes a ranked subject whose representative image changes', () => {
    component.setRankedRowMode(true);
    fixture.detectChanges();
    const replacement = Object.assign(new GalleryImage(), state.images[0]);
    state.images[0] = replacement;
    component.refreshComparisonRelations();
    fixture.detectChanges();
    expect((component as any).rankedSubjects[0]).toEqual({ id: 'image:0', image: replacement });
    expect((component as any).rankedSubjects[0].image).toBe(replacement);
  });

  it('supports skip and restart and shows completion after the last placement', () => {
    component.setRankedRowMode(true);
    fixture.detectChanges();
    component.skipActiveImage();
    expect(sort.activeInsertion.imageId).toBe('image:11');
    component.resetActiveImage();
    expect(sort.activeInsertion).toEqual({ imageId: 'image:11', low: 0, high: 10 });
    (component as any).placeInRankedRow({ subjectId: 'image:11', index: 0 });
    (component as any).placeInRankedRow({ subjectId: 'image:10', index: 11 });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-image-ranking-row')).toBeNull();
    expect(fixture.nativeElement.querySelector('.comparison-empty').textContent).toContain('Ranking complete.');
  });
});

describe('ImageTournamentComponent mobile comparison', () => {
  let fixture: ComponentFixture<ImageTournamentComponent>;
  let component: ImageTournamentComponent;
  let imageA: GalleryImage;
  let imageB: GalleryImage;
  let answer: jasmine.Spy;
  let save: jasmine.Spy;
  let state: GalleryStateService;

  beforeEach(async () => {
    imageA = Object.assign(new GalleryImage(), {
      id: 'a',
      name: 'A.jpg',
      mimeType: 'image/jpeg',
      contentLink: 'a.jpg',
      thumbnailLink: 'a-thumbnail.jpg'
    });
    imageB = Object.assign(new GalleryImage(), {
      id: 'b',
      name: 'B.jpg',
      mimeType: 'image/jpeg',
      contentLink: 'b.jpg',
      thumbnailLink: 'b-thumbnail.jpg'
    });
    answer = jasmine.createSpy('answer');
    save = jasmine.createSpy('save');
    const stateVersion = signal(0);
    const imageSort = {
      stateVersion,
      currentComparisonIds: ['image:a', 'image:b'],
      rankedImageIds: [],
      pendingCountIncludingActive: 2,
      activeInsertion: null,
      answer,
      getState: () => ({}),
      start: jasmine.createSpy('start'),
      getOverlayIds: () => ({ winners: [], losers: [] }),
      canCompareAgainstRankedImage: () => false,
      setComparisonOpponent: () => false,
      resetActiveInsertion: jasmine.createSpy('resetActiveInsertion'),
      skipActiveInsertion: jasmine.createSpy('skipActiveInsertion')
    };
    state = {
      settings: { showComparisonProgress: false, showComparisonRelations: false },
      images: [imageA, imageB],
      imageGroups: [],
      imageSort,
      fullscreenImage: signal(null),
      sortState: null
    } as unknown as GalleryStateService;

    await TestBed.configureTestingModule({
      imports: [ImageTournamentComponent],
      providers: [
        { provide: DialogService, useValue: {} },
        { provide: GallerySerializationService, useValue: { save } },
        { provide: GalleryStateService, useValue: state }
      ]
    }).overrideComponent(ImageTournamentComponent, {
      remove: { imports: [ImageComponent] },
      add: { imports: [TestImageComponent] }
    }).compileComponents();

    fixture = TestBed.createComponent(ImageTournamentComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function setMobileLayout(matches: boolean): void {
    spyOn(window, 'matchMedia').and.returnValue({ matches } as MediaQueryList);
  }

  function markImagesReady(): void {
    (component as any).comparisonImagesReady = [true, true];
  }

  it('opens a tapped image fullscreen on portrait phones without voting', async () => {
    setMobileLayout(true);
    markImagesReady();

    await (component as any).onComparisonImageClick(imageB);

    expect(state.fullscreenImage()).toBe(imageB);
    expect(answer).not.toHaveBeenCalled();
  });

  it('retains tap-to-vote outside the portrait phone layout', async () => {
    setMobileLayout(false);
    markImagesReady();

    await (component as any).onComparisonImageClick(imageA);

    expect(answer).toHaveBeenCalledOnceWith('image:a');
    expect(save).toHaveBeenCalledWith(true);
  });

  it('tracks the closest vertically snapped comparison page', () => {
    setMobileLayout(true);
    const columns = [{ offsetTop: 20 }, { offsetTop: 420 }];
    const element = {
      scrollTop: 250,
      querySelectorAll: () => columns
    } as unknown as HTMLElement;

    (component as any).onComparisonScroll(element);

    expect((component as any).mobileComparisonIndex).toBe(1);
  });

  it('votes for the page visible when the mobile action is pressed', async () => {
    markImagesReady();
    spyOn<any>(component, 'getClosestComparisonIndex').and.returnValue(1);
    const event = {
      preventDefault: jasmine.createSpy('preventDefault'),
      stopPropagation: jasmine.createSpy('stopPropagation')
    } as unknown as MouseEvent;

    await (component as any).chooseCurrentComparisonImage(event);

    expect(answer).toHaveBeenCalledOnceWith('image:b');
    expect((component as any).mobileComparisonIndex).toBe(1);
  });

  it('keeps the current page after an ordinary vote', async () => {
    markImagesReady();
    (component as any).mobileComparisonIndex = 1;

    await (component as any).onImageClick(imageB);

    expect((component as any).mobileComparisonIndex).toBe(1);
  });

  it('returns to the first page when the ranking is reset', () => {
    (component as any).mobileComparisonIndex = 1;
    const comparison = fixture.nativeElement.querySelector('.comparison') as HTMLElement;
    comparison.scrollTop = 100;

    component.resetSort();

    expect((component as any).mobileComparisonIndex).toBe(0);
    expect(comparison.scrollTop).toBe(0);
  });

  it('returns to the first page when entering comparison mode', () => {
    (component as any).mobileComparisonIndex = 1;
    const comparison = fixture.nativeElement.querySelector('.comparison') as HTMLElement;
    comparison.scrollTop = 100;

    component.onEnterTournament();

    expect((component as any).mobileComparisonIndex).toBe(0);
    expect(comparison.scrollTop).toBe(0);
  });

  it('disables the mobile choice until both images are ready and while a consistency warning is open', () => {
    const button = fixture.nativeElement.querySelector('.mobile-comparison-choice') as HTMLButtonElement;
    expect(button.disabled).toBeTrue();

    markImagesReady();
    fixture.detectChanges();
    expect(button.disabled).toBeFalse();

    (component as any).consistencyWarningOpen = true;
    fixture.detectChanges();
    expect(button.disabled).toBeTrue();
  });

  it('places the mobile choice above the progress bar', () => {
    state.settings.showComparisonProgress = true;
    fixture.detectChanges();
    const wrapper = fixture.nativeElement.querySelector('.comparison-wrapper') as HTMLElement;
    const actions = wrapper.querySelector('.mobile-comparison-actions');
    const progress = wrapper.querySelector('.progress-remaining');

    expect(actions.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the other image preview in each comparison page', () => {
    const previews = Array.from(fixture.nativeElement.querySelectorAll('.mobile-other-image-preview')) as HTMLButtonElement[];

    expect(previews.length).toBe(2);
    expect(previews[0].classList).toContain('mobile-other-image-preview-bottom');
    expect(previews[0].querySelector('img').src).toContain('b-thumbnail.jpg');
    expect(previews[1].classList).toContain('mobile-other-image-preview-top');
    expect(previews[1].querySelector('img').src).toContain('a-thumbnail.jpg');
  });

  it('scrolls to the comparison page selected from an image preview', () => {
    const comparison = fixture.nativeElement.querySelector('.comparison') as HTMLElement;
    const columns = Array.from(comparison.querySelectorAll<HTMLElement>(':scope > .comparison-column'));
    const scrollTo = spyOn(comparison, 'scrollTo') as jasmine.Spy;
    spyOnProperty(columns[0], 'offsetTop', 'get').and.returnValue(10);
    spyOnProperty(columns[1], 'offsetTop', 'get').and.returnValue(410);
    const event = {
      preventDefault: jasmine.createSpy('preventDefault'),
      stopPropagation: jasmine.createSpy('stopPropagation')
    } as unknown as MouseEvent;

    (component as any).showMobileComparisonPage(1, event);

    expect((component as any).mobileComparisonIndex).toBe(1);
    expect(scrollTo).toHaveBeenCalledOnceWith({ top: 400, behavior: 'smooth' });
  });
});
