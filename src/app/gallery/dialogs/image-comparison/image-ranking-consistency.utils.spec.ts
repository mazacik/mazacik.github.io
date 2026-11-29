import { ImageRankingConsistencyUtils } from './image-ranking-consistency.utils';

describe('ImageRankingConsistencyUtils', () => {
  const rankedSubjectIds = Array.from({ length: 25 }, (_, index) => `image:${index}`);

  it('returns null when a pair cannot be created', () => {
    expect(ImageRankingConsistencyUtils.createCheck([], () => 0)).toBeNull();
    expect(ImageRankingConsistencyUtils.createCheck(['image:0'], () => 0)).toBeNull();
  });

  for (const anchor of [0, 2, 12, 24]) {
    it(`assigns the exact distance weights to available neighbors of rank index ${anchor}`, () => {
      const expected = rankedSubjectIds.map((_, index) => {
        const distance = Math.abs(index - anchor);
        return distance === 0 ? 0 : Math.max(0, 11 - distance);
      });
      const totalWeight = expected.reduce((sum, weight) => sum + weight, 0);
      const counts = rankedSubjectIds.map(() => 0);
      for (let ticket = 0; ticket < totalWeight; ticket++) {
        const rolls = [(anchor + 0.5) / rankedSubjectIds.length, (ticket + 0.5) / totalWeight, 0];
        const check = ImageRankingConsistencyUtils.createCheck(rankedSubjectIds, () => rolls.shift());
        expect(check.comparisonSubjectIds).toContain(rankedSubjectIds[anchor]);
        const opponent = check.comparisonSubjectIds.find(id => id !== rankedSubjectIds[anchor]);
        counts[rankedSubjectIds.indexOf(opponent)]++;
      }
      expect(counts).toEqual(expected);
    });
  }

  it('can display the lower-ranked subject first', () => {
    const randomValues = [0, 0, 0.75];
    const check = ImageRankingConsistencyUtils.createCheck(['image:4', 'image:6'], () => randomValues.shift());

    expect(check).toEqual({
      comparisonSubjectIds: ['image:6', 'image:4'],
      higherRankedSubjectId: 'image:4',
    });
  });
});
