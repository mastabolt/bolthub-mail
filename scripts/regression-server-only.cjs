// This Node-only test has no client bundle. Permit imports of server-only modules
// without React's react-server condition, which breaks Next's navigation imports.
const Module = require("node:module")
const filename = require.resolve("server-only")
const stub = new Module(filename)
stub.filename = filename
stub.loaded = true
require.cache[filename] = stub
