# Documentation

The public documents for Jamo. The design document, architecture decision records,
threat models and contributor rules are kept privately and are not in this repository.

| Document | What it covers |
| --- | --- |
| [Error code catalogue](design/error-codes.md) | The single error shape every service returns, and every code it can carry |
| [Dependency register](security/dependencies.md) | Each dependency with native code, install scripts or network access, why it is needed and how it is contained. CI checks it. |
| [Signing commits with SSH](security/commit-signing.md) | How to set up the signed commits the `main` branch requires |
| [Transfer register](compliance/transfer-register.md) | Every outside service that receives data from Jamo, and why. Empty for now: no data leaves Jamo. |
| [Screenshots](images/screens) | Screenshots of the current app, used in the [main README](../README.md) |

## The legacy app

The original UIKit app, FinaTrack, is kept in [`legacy/uikit/`](../legacy/uikit/README.md)
with its own README and screenshots. It is no longer developed.
