# Classic parental app time — implementation checkpoint

This draft introduces the shared API provider interface and separate app-time budget. The box does NOT advertise parental_app_time yet: no real Classic game lifecycle has been connected. Existing listening, photo and tile limits must not be used as substitute game counters.

Contract: splitti/MuPiBox-homeassistant PR #1 and splitti/MuPiBox-NG PR #224. The HA endpoint is scope gated; the new optional scope is available only with an attached provider, and shown in local pairing approval. State uses the identical JSON field names. No admin credentials or unencrypted fallback.

Remaining before enabling the capability:
- Identify the actual Classic game/app lifecycle and explicitly classify limited game apps (do not count clock, NFC, media controls, weather or all extension overlays).
- Bind trusted runtime admission and activity to AppTimeBudget, measure monotonic time only while active, close/block on exhaustion, keep exempt apps and existing quiet restrictions intact. Batch checkpoints at a reasonable cadence, and handle local midnight, restarts and suspend.
- Decide active-user versus box-wide semantics with the existing Classic multi-user model. Do not mix or silently reset accounts when switching users. Add authenticated parent settings and the admin UI for daily limits; keep HA's weekday limit read-only until the shared write contract is agreed.
- Add end-to-end permission, policy, lifecycle, persistence and HA tests; confirm on Classic hardware. Never attach the provider or advertise the capability merely to make HA entities appear.
- Align bonus cap and persistence semantics with NG before release: the current core uses a safety cap of 1440 bonus minutes/day and rejects corrupt checkpoints.
- Integrate the release with the actual Classic test release pipeline, not the stable channel.
