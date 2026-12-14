export interface ImageRankingConsistencyCheck {
  comparisonSubjectIds: [string, string];
  higherRankedSubjectId: string;
}

export abstract class ImageRankingConsistencyUtils {
  public static createCheck(rankedSubjectIds: string[], random: () => number = Math.random): ImageRankingConsistencyCheck | null {
    if ((rankedSubjectIds?.length ?? 0) < 2) {
      return null;
    }

    const range = Math.min(10, Math.ceil(rankedSubjectIds.length / 20));
    const anchorIndex = this.randomIndex(rankedSubjectIds.length, random);
    const first = Math.max(0, anchorIndex - range);
    const last = Math.min(rankedSubjectIds.length - 1, anchorIndex + range);
    const neighbors: { index: number; cumulativeWeight: number }[] = [];
    let totalWeight = 0;
    for (let index = first; index <= last; index++) {
      if (index === anchorIndex) continue;
      totalWeight += range + 1 - Math.abs(index - anchorIndex);
      neighbors.push({ index, cumulativeWeight: totalWeight });
    }
    const roll = this.randomIndex(totalWeight, random);
    const neighborIndex = neighbors.find(neighbor => roll < neighbor.cumulativeWeight).index;
    const higherRankedSubjectId = rankedSubjectIds[Math.min(anchorIndex, neighborIndex)];
    const lowerRankedSubjectId = rankedSubjectIds[Math.max(anchorIndex, neighborIndex)];
    const comparisonSubjectIds: [string, string] = random() < 0.5 ? [higherRankedSubjectId, lowerRankedSubjectId] : [lowerRankedSubjectId, higherRankedSubjectId];

    return {
      comparisonSubjectIds,
      higherRankedSubjectId,
    };
  }

  private static randomIndex(length: number, random: () => number): number {
    return Math.floor(random() * length);
  }
}
