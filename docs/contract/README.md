# Listing Guard API contract snapshot

These files are read-only copies of the public contract of the Listing Guard API. They let the extension's CI detect
drift between its TypeScript types and the API without needing access to the API repository.

| Snapshot file | Source file in `thanhdatpb/Listing-Guard` | Source commit |
|---|---|---|
| `openapi.snapshot.json` | `docs/api/openapi.json` | `c07b1e87b6bd00095d889137edd942073a73cc30` |
| `input-schema.snapshot.md` | `docs/input-schema.md` | `c07b1e87b6bd00095d889137edd942073a73cc30` |

SHA-256 of the snapshot files with line endings normalised to LF. `src/contract/contract.test.ts` fails if a file no
longer matches, so a snapshot cannot be edited by accident:

```text
1339a656b4aafd7f7f62322f2e513ca4343cf305c49d17b068f452c5ba4e0ab2  openapi.snapshot.json
0d9bf1016feec3cf35f2bc510393f05b0c5fc236edb5a09f1ace669f3ac8f07c  input-schema.snapshot.md
```

## Why there are two files

`openapi.snapshot.json` describes responses, limits and usage. It describes the request body of `POST /api/v1/checks`
only as a free-form JSON object, so the listing fields (`title`, `tags`, `customization`, …) are defined by
`input-schema.snapshot.md`, which the API repository itself holds equal to its normalizers with a test.

## Updating the snapshot

1. Note the full hash of the API commit and read the files with `git show <commit>:<path>`.
2. Copy `docs/api/openapi.json` and `docs/input-schema.md` over the snapshot files without modifying them.
3. Replace the commit and the two hashes above (`sha256sum` of each file).
4. Run `npm test`. A failure of `src/contract/contract.test.ts` is the point of this process: each message names the
   type and field that changed. Update `src/shared/api-types.ts` or `src/adapters/marketplace-adapter.ts`, or, for a
   field the extension deliberately does not read, extend the `unmodelled` list of that type in the test with a reason.
5. Record the change in an ADR if it changes how the extension behaves.

Never edit a snapshot file to make a test pass.
