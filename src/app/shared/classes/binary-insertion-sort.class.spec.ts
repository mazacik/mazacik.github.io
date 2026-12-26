import { BinaryInsertionSort } from './binary-insertion-sort.class';

describe('BinaryInsertionSort direct placement', () => {
  let sort: BinaryInsertionSort;

  beforeEach(() => {
    sort = new BinaryInsertionSort();
    sort.start(['a', 'b', 'c', 'active', 'next'], {
      rankedImageIds: ['a', 'b', 'c'],
      pendingImageIds: ['next'],
      activeInsertion: { imageId: 'active', low: 1, high: 2 }
    });
  });

  for (const [index, expected] of [
    [0, ['active', 'a', 'b', 'c']],
    [1, ['a', 'active', 'b', 'c']],
    [3, ['a', 'b', 'c', 'active']]
  ] as [number, string[]][]) {
    it(`places at gap ${index}, overriding the narrowed interval and advancing once`, () => {
      const version = sort.stateVersion();
      expect(sort.placeActiveInsertion('active', index)).toBeTrue();
      expect(sort.rankedImageIds).toEqual(expected);
      expect(sort.activeInsertion).toEqual({ imageId: 'next', low: 0, high: 4 });
      expect(sort.pendingImageIds).toEqual([]);
      expect(sort.stateVersion()).toBe(version + 1);
    });
  }

  it('rejects invalid indexes without changing state or notifying', () => {
    const before = sort.getState();
    const version = sort.stateVersion();
    for (const index of [-1, 4, 1.5, NaN, Infinity]) {
      expect(sort.placeActiveInsertion('active', index)).toBeFalse();
      expect(sort.getState()).toEqual(before);
      expect(sort.stateVersion()).toBe(version);
    }
  });

  it('rejects stale and unrelated subjects, including a duplicate confirmation', () => {
    expect(sort.placeActiveInsertion('a', 1)).toBeFalse();
    expect(sort.placeActiveInsertion('missing', 1)).toBeFalse();
    sort.placeActiveInsertion('active', 1);
    const before = sort.getState();
    expect(sort.placeActiveInsertion('active', 1)).toBeFalse();
    expect(sort.getState()).toEqual(before);
  });

  it('clears an opponent override for the next image', () => {
    sort.setComparisonOpponent('b');
    sort.placeActiveInsertion('active', 0);
    expect(sort.currentComparisonIds).toEqual(['next', 'b']);
  });

  it('retries a ranked entry from scratch and restores the interrupted entry to the pool once', () => {
    const ids = ['a', 'b', 'c', 'd', 'active', 'next'];
    sort.start(ids, {
      rankedImageIds: ['a', 'b', 'c', 'd'], pendingImageIds: ['next'],
      activeInsertion: { imageId: 'active', low: 0, high: 3 }
    });
    expect(sort.setComparisonOpponent('a')).toBeTrue();
    const version = sort.stateVersion();
    expect(sort.retryRankedImage('b')).toBeTrue();
    expect(sort.stateVersion()).toBe(version + 1);
    expect(sort.rankedImageIds).toEqual(['a', 'c', 'd']);
    expect(sort.currentComparisonIds).toEqual(['b', 'c']);
    expect(sort.activeInsertion).toEqual({ imageId: 'b', low: 0, high: 3 });
    expect(sort.pendingImageIds).toEqual(jasmine.arrayWithExactContents(['active', 'next']));

    const saved = sort.getState();
    expect(sort.retryRankedImage('b')).toBeFalse();
    expect(sort.getState()).toEqual(saved);
    sort.start(ids, saved);
    expect(sort.getState()).toEqual(saved);
    expect(sort.currentComparisonIds).toEqual(['b', 'c']);
  });

  it('retries a completed ranking and protects the last remaining opponent', () => {
    sort.start(['a', 'b'], { rankedImageIds: ['a', 'b'], pendingImageIds: [], activeInsertion: null });
    expect(sort.retryRankedImage('b')).toBeTrue();
    expect(sort.currentComparisonIds).toEqual(['b', 'a']);
    const before = sort.getState();
    expect(sort.retryRankedImage('a')).toBeFalse();
    expect(sort.getState()).toEqual(before);
    sort.answer('b');
    expect(sort.rankedImageIds).toEqual(['b', 'a']);
    expect(sort.pendingCountIncludingActive).toBe(0);
  });

  it('completes the ranking and preserves the saved state shape', () => {
    sort.placeActiveInsertion('active', 0);
    sort.placeActiveInsertion('next', 4);
    expect(sort.currentComparisonIds).toBeNull();
    expect(sort.pendingCountIncludingActive).toBe(0);
    const saved = sort.getState();
    expect(Object.keys(saved).sort()).toEqual(['activeInsertion', 'pendingImageIds', 'rankedImageIds']);
    sort.start(['a', 'b', 'c', 'active', 'next'], saved);
    expect(sort.getState()).toEqual(saved);
    expect(sort.placeActiveInsertion('next', 0)).toBeFalse();
  });

  it('preserves ranking progress when loading a save with obsolete range limits', () => {
    const progress = sort.getState();
    const saved = { ...progress, sortedTopId: 'a', sortedBottomId: 'c' };
    sort.start(['a', 'b', 'c', 'active', 'next'], saved);
    expect(sort.getState()).toEqual(progress);
  });
});
