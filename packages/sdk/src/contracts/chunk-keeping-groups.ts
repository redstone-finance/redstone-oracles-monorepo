import _ from "lodash";

export function chunkKeepingGroups(feedIds: string[], batchSize: number, feedGroups: string[][]) {
  if (!feedGroups.length) {
    return _.chunk(feedIds, batchSize);
  }

  const batches: string[][] = [];
  const largestGroupsFirst = _.sortBy(
    groupFeedIdsTogether(feedIds, feedGroups),
    (groupFeedIds) => -groupFeedIds.length
  );
  for (const groupFeedIds of largestGroupsFirst) {
    const batchWithRoom = batches.find((batch) => batch.length + groupFeedIds.length <= batchSize);
    if (batchWithRoom) {
      batchWithRoom.push(...groupFeedIds);
    } else {
      batches.push(groupFeedIds);
    }
  }

  return batches;
}

export function mergeOverlappingGroups(feedGroups: string[][]) {
  return feedGroups.reduce((mergedGroups: string[][], group) => {
    const [overlappingGroups, separateGroups] = _.partition(mergedGroups, (mergedGroup) =>
      mergedGroup.some((feedId) => group.includes(feedId))
    );

    return [...separateGroups, _.union(group, ...overlappingGroups)];
  }, []);
}

function groupFeedIdsTogether(feedIds: string[], feedGroups: string[][]) {
  const mergedGroups = mergeOverlappingGroups(feedGroups);
  const groupedFeedIds = feedIds.map((feedId) => {
    const feedGroup = mergedGroups.find((group) => group.includes(feedId)) ?? [feedId];

    return feedIds.filter((groupFeedId) => feedGroup.includes(groupFeedId));
  });

  return _.uniqWith(groupedFeedIds, (left, right) => _.isEqual(left, right));
}
