# Contributing

Issues and pull requests are welcome.

- **License.** sinemotion is source-available under PolyForm Small Business 1.0.0. Your first pull
  request asks you to sign the [Contributor License Agreement](CLA.md) with one comment; it lets your
  contribution also be offered under the commercial license (see the README).
- **Clean room.** sinemotion's Remotion compatibility is an independent implementation. Do not copy
  Remotion source code, and do not write sinemotion code while reading Remotion's source. Matching its
  public API and documented behavior is fine.
- **Tests.** `npm run test:unit` runs anywhere; `npm test` needs Chrome 157+ with a GPU and ffmpeg.
  Say in the PR which platform you ran it on.
