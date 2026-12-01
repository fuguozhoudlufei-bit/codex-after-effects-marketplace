# Runtime provenance

The file queue, native renderer and bridge file-handling code are adapted from [after-effects-mcp-enhanced](https://github.com/ku1x/after-effects-mcp-enhanced/tree/b10c1552acf78d47a00472805b20ed7daba9872a) under the MIT license in this directory. The public edition exposes typed local operations, validates the queue owner and bridge edition, and refuses to replace another active bridge. Its AE script is readable source in `build/ae-mcp-v2.jsx`.

The local stdio server loads the bundled MCP SDK and Zod from `vendor/sdk.cjs`. See `vendor/THIRD_PARTY_LICENSES.txt` for licenses from every bundled npm package. Users only need a supported Node and After Effects installation.

To reproduce the JavaScript bundle as a maintainer, enter `runtime/maintainers`, run `npm ci --ignore-scripts --no-audit`, then run `node build-vendor.mjs`. This build uses the checked-in lockfile and esbuild's platform package. Run `node --test runtime/test/*.test.mjs` from the plugin root to test the distributed server without AE.

The packaged server works offline. It uses stdio, the local filesystem, and native macOS scripting to contact AE only on an explicit bridge launch. A bounded public command map is compiled into the AE script. A running legacy MCP queue is a different protocol edition.
