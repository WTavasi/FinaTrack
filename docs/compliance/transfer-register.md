# Transfer register

[ADR-0013](../adr/0013-region-pinning-cross-border.md). Every processor or external API that
receives data from FinaTrack: what is sent, where it goes, the legal basis and the safeguard.

*This register records FinaTrack's design. It is not legal advice; it is reviewed with a data
protection professional before launch (DESIGN.md §19, item 8).*

CI (`backend/scripts/ci/egress-acl.mts`) fails if an entry in `infra/egress/allowlist.yaml`
names a `transferRegisterId` that has no row here.

| Id | Recipient | Data sent | Country | Legal basis | Safeguard | Added |
| --- | --- | --- | --- | --- | --- | --- |

No data leaves FinaTrack in Phase 0: the egress allowlist is empty.
