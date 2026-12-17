{
  operator: $operator,
  auditors: [],
  readers: ([$viewer] + ($readers | split(" ") | map(select(length > 0)))),
  definition: $definition,
  fanout: "100",
  keptRounds: "100",
  keepPeriod: {microseconds: "60000000"},
  retention: {microseconds: "86400000000"},
  pendingRounds: [],
  metaRoundRegistry: null
}
