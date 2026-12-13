---
kolvHash: 7b59e92e1e11c96506c4f98e0001e54442017a9deca5cf6177ecdabd8a217165
title: kolv Source Locations (compile snapshot)
category: Source Locations
tags: [kolv-source-locations, codebase, kolv]
summary: "Static declarations with nearby identifiers, line numbers and vocabulary terms from documentation."
updatedAt: "2026-12-13T16:28:05.253Z"
sources: [/home/runner/work/kolv/kolv]
---

# kolv Source Locations (compile snapshot)

Static declarations with nearby identifiers, line numbers and vocabulary terms from documentation.

- `packages/cli/src/index.ts:75` · `requestLines` · L76 `setEncoding` · L76 `process.stdin` · L79 `split` · L80 `slice` · L75 `async` · L78 `chunk` · L80 `lines.pop` · L78 `await` · topics: client send
- `packages/cli/src/index.ts:92` · `parseCommandArgs` · L110 `val.trim` · L114 `values.set` · L128 `booleans.add` · L107 `VALUE_FLAGS.has` · L127 `BOOL_FLAGS.has` · L100 `rawArgs.slice` · L103 `arg.startsWith` · L104 `arg.indexOf`
- `packages/cli/src/index.ts:140` · `conditions` · L144 `JSON.parse` · L141 `args.values` · L141 `get` · L144 `parseConditions` · L146 `Error` · L140 `ParsedCliArgs` · L141 `text`
- `packages/cli/src/index.ts:150` · `assertExistingVault` · L151 `path.resolve` · L152 `path.join` · L153 `Error` · L150 `vaultDir` · L150 `string` · L152 `fs.existsSync`
- `packages/cli/src/index.ts:157` · `isPlainObject` · L158 `Array.isArray` · L158 `Boolean` · L157 `string`
- `packages/cli/src/index.ts:161` · `agentGuide` · L162 `path.dirname` · L162 `path.relative` · L161 `filePath` · L162 `replace` · L161 `string` · L161 `projectName` · L161 `vaultDir` · L161 `boolean`
- `packages/cli/src/index.ts:182` · `main` · L224 `path.resolve` · L191 `parseCommandArgs` · L192 `parsed.booleans` · L197 `parsed.values` · L205 `VALID_SCHEMAS.has` · L191 `args.slice` · L203 `process.cwd` · L218 `vault.close`
- `packages/cli/src/index.ts:377` · `trigger` · L396 `console.error` · L377 `async` · L390 `res.autoMerged` · L396 `err.message` · L377 `string` · L386 `value` · L388 `autoMergeClean` · L390 `length`
- `packages/cli/src/index.ts:384` · `runPromise` · L396 `console.error` · L384 `async` · L390 `res.autoMerged` · L396 `err.message` · L386 `value` · L388 `autoMergeClean` · L390 `length` · L386 `vault.compile`
- `packages/cli/src/index.ts:435` · `shutdown` · L441 `watcher.close` · L447 `vault.close` · L439 `clearTimeout` · L451 `resolve` · L454 `activeCompilePromise.finally` · L456 `finish` · L436 `shuttingDown` · L438 `pendingReason`
- `packages/cli/src/index.ts:445` · `finish` · L447 `vault.close` · L451 `resolve`
- `packages/cli/src/index.ts:954` · `shutdown` · L956 `server.closeAllConnections` · L955 `server.close` · L959 `setTimeout` · L955 `process.exit` · L959 `unref`
- `packages/cli/src/index.ts:985` · `printHelp` · L986 `console.log`
- `packages/cli/src/server.ts:48` · `recallOptions` · L52 `parseConditions` · L50 `HttpError` · L48 `string` · L49 `body.details` · L52 `body.when`
- `packages/cli/src/server.ts:58` · `getMcpEntry` · L59 `path.resolve` · L60 `process.execPath` · L59 `path.basename` · L60 `path.join` · L58 `vaultDir` · L58 `string` · L60 `command` · L59 `fs.existsSync`
- `packages/cli/src/server.ts:75` · `HttpError.constructor` · L77 `this.status` · L75 `status` · L75 `number` · L75 `message` · L75 `string` · L76 `super`
- `packages/cli/src/server.ts:116` · `formatHostForUrl` · L117 `host.startsWith` · L116 `string` · L117 `host.includes` · L116 `host`
- `packages/cli/src/server.ts:120` · `isLoopbackHostHeader` · L122 `toLowerCase` · L123 `formatHostForUrl` · L128 `portStr` · L122 `hostHeader.trim` · L125 `trimmed.match` · L123 `Set` · L130 `Number` · L120 `string`
- `packages/cli/src/server.ts:134` · `isAllowedOrigin` · L138 `parsed.hostname` · L137 `parsed.protocol` · L138 `toLowerCase` · L136 `URL` · L138 `replace` · L134 `string` · L134 `boolean`
- `packages/cli/src/server.ts:145` · `decodePathSegment` · L149 `HttpError` · L145 `string` · L147 `decodeURIComponent`
- `packages/cli/src/server.ts:153` · `shellSingleQuote` · L153 `string`
- `packages/cli/src/server.ts:157` · `isPlainObject` · L158 `Array.isArray` · L158 `Boolean` · L157 `string`
- `packages/cli/src/server.ts:161` · `validateCompileInputs` · L184 `item.filename` · L178 `item.value` · L181 `item.title` · L162 `Array.isArray` · L162 `raw.length` · L163 `HttpError` · L174 `item.kind` · L178 `trim`
- `packages/cli/src/server.ts:197` · `sanitizeConfigPatch` · L248 `parsed.protocol` · L207 `VALID_SCHEMAS.has` · L200 `raw.vaultName` · L201 `trim` · L202 `HttpError` · L204 `patch.vaultName` · L204 `slice` · L206 `raw.schema`
- `packages/cli/src/server.ts:270` · `sanitizeRuntimeOptions` · L342 `baseUrl.trim` · L306 `parsed.protocol` · L330 `model.trim` · L273 `HttpError` · L284 `trim` · L284 `slice` · L296 `raw.baseUrl` · L302 `URL`
- `packages/cli/src/server.ts:363` · `sameOrigin` · L367 `URL` · L363 `string` · L363 `boolean`
- `packages/cli/src/server.ts:392` · `mapProposalError` · L394 `err.message` · L394 `String` · L395 `i.test` · L392 `HttpError`
- `packages/cli/src/server.ts:402` · `startKolvServer` · L432 `userVault.getConfig` · L434 `userVault.rootDir` · L464 `reqUrl.searchParams` · L406 `Number.isInteger` · L479 `path.resolve` · L403 `options.port` · L404 `options.host` · L427 `options.vaultDir`
- `packages/cli/src/server.ts:415` · `closeAllVaults` · L416 `registry.values` · L423 `registry.clear` · L418 `entry.vault` · L418 `close`
- `packages/cli/src/server.ts:463` · `getVault` · L464 `reqUrl.searchParams` · L468 `HttpError` · L463 `reqUrl` · L472 `defaultVaultId` · L466 `registry.get` · L464 `get` · L463 `VaultRegistryEntry`
- `packages/cli/src/server.ts:569` · `onListenError` · L570 `closeAllVaults` · L571 `reject`
- `packages/cli/src/server.ts:586` · `resolveSafeCitationFile` · L618 `path.dirname` · L597 `lineMatch` · L594 `field.trim` · L597 `trimmed.match` · L609 `allowedRoots.push` · L616 `path.basename` · L623 `process.cwd` · L627 `path.isAbsolute`
- `packages/cli/src/server.ts:606` · `pushRoot` · L608 `isDirectory` · L606 `dir` · L606 `string` · L608 `fs.existsSync` · L608 `fs.statSync` · L609 `allowedRoots.push` · L609 `fs.realpathSync`
- `packages/cli/src/server.ts:651` · `withVaultWriteLock` · L652 `vaultWriteLocks.get` · L652 `Promise.resolve` · L658 `vaultWriteLocks.set` · L666 `vaultWriteLocks.delete` · L651 `async` · L651 `vaultKey` · L651 `string` · L651 `task`
- `packages/cli/src/server.ts:671` · `handleApi` · L748 `reqUrl.searchParams` · L673 `http.ServerResponse` · L709 `parsed.protocol` · L748 `includeUserFolders` · L749 `process.cwd` · L672 `http.IncomingMessage` · L682 `detectLocalEnvironmentProviders` · L683 `sendJson`
- `packages/cli/src/server.ts:1006` · `writeSse` · L1007 `res.writableEnded` · L1006 `event` · L1006 `string` · L1009 `res.write` · L1007 `res.destroyed`
- `packages/cli/src/server.ts:1443` · `upsertMcpJson` · L1444 `path.dirname` · L1447 `fs.readFileSync` · L1467 `fs.writeFileSync` · L1468 `path.relative` · L1450 `JSON.parse` · L1457 `Array.isArray` · L1468 `writtenFiles.push` · L1452 `HttpError`
- `packages/cli/src/server.ts:1519` · `serveStatic` · L1564 `fs.createReadStream` · L1530 `path.resolve` · L1531 `decoded.replace` · L1519 `http.ServerResponse` · L1525 `decodePathSegment` · L1553 `toLowerCase` · L1519 `rootDir` · L1530 `resolvedRoot`
- `packages/cli/src/server.ts:1534` · `isInsideRoot` · L1535 `candidate.startsWith` · L1538 `real.startsWith` · L1535 `path.sep` · L1534 `string` · L1534 `boolean` · L1535 `resolvedRoot` · L1537 `fs.realpathSync`
- `packages/cli/src/server.ts:1578` · `readJsonObject` · L1604 `chunk.byteLength` · L1578 `maxBytes` · L1588 `totalBytes` · L1580 `Number.isFinite` · L1610 `chunks.push` · L1615 `Buffer.concat` · L1621 `JSON.parse` · L1578 `http.IncomingMessage`
- `packages/cli/src/server.ts:1591` · `finishReject` · L1594 `reject`
- `packages/cli/src/server.ts:1596` · `finishResolve` · L1596 `string` · L1599 `resolve`
- `packages/cli/src/server.ts:1648` · `pickNativeFolder` · L1667 `stdout.trim` · L1651 `execFile` · L1664 `HttpError` · L1672 `process.platform` · L1648 `string` · L1649 `resolve` · L1650 `cmd` · L1651 `timeout`
- `packages/cli/src/server.ts:1650` · `run` · L1667 `stdout.trim` · L1651 `execFile` · L1661 `resolve` · L1664 `HttpError` · L1650 `cmd` · L1650 `string` · L1651 `timeout` · L1651 `encoding`
- `packages/cli/src/server.ts:1693` · `sendJson` · L1693 `http.ServerResponse` · L1695 `res.writeHead` · L1699 `res.end` · L1694 `res.writableEnded` · L1693 `status` · L1693 `number` · L1699 `JSON.stringify` · L1694 `res.destroyed`
- `packages/core/semantic/encoder.py:14` · `load_model` · L18 `ort.SessionOptions` · L19 `options.intra_op_num_threads` · L20 `options.inter_op_num_threads` · L14 `max_length` · L17 `pad_token` · L15 `Tokenizer.from_file` · L17 `tokenizer.enable_padding` · L21 `ort.InferenceSession`
- `packages/core/semantic/encoder.py:27` · `encode` · L50 `ValueError` · L34 `tokenizer.encode_batch` · L28 `load_model` · L29 `np.empty` · L35 `np.array` · L36 `t.attention_mask` · L37 `session.run` · L46 `np.maximum`
- `packages/core/semantic/encoder.py:54` · `rerank` · L58 `tokenizer.encode_batch` · L55 `load_model` · L56 `np.empty` · L59 `np.array` · L60 `t.attention_mask` · L61 `session.run` · L56 `len` · L57 `range`
- `packages/core/src/business-terms.ts:7` · `termKey` · L7 `toLowerCase` · L7 `s.normalize` · L7 `trim` · L7 `replace` · L7 `string`
- `packages/core/src/business-terms.ts:9` · `safeName` · L9 `string` · L11 `u.test` · L12 `iu.test` · L15 `test`
- `packages/core/src/business-terms.ts:22` · `definitions` · L25 `text.slice` · L30 `row.startsWith` · L34 `row.replace` · L33 `row.length` · L26 `raw.trim` · L25 `split` · L34 `replace` · L42 `trim` · topics: word evidence
- `packages/core/src/business-terms.ts:46` · `han` · L46 `string` · L46 `u.test`
- `packages/core/src/business-terms.ts:47` · `technical` · L47 `string` · L47 `i.test`
- `packages/core/src/business-terms.ts:59` · `isGlossaryFile` · L59 `name` · L59 `string` · L60 `i.test` · topics: list schema name file
- `packages/core/src/business-terms.ts:63` · `glossaryJson` · L73 `text.split` · L74 `row.matchAll` · L64 `text.length` · L71 `rows.length` · L75 `lines.length` · L67 `JSON.parse` · L71 `Array.isArray` · L74 `lines.push`
- `packages/core/src/business-terms.ts:88` · `termSection` · L89 `isGlossaryFile` · L90 `entries.length` · L94 `t.line` · L94 `t.name` · L88 `text` · L88 `string` · L88 `boolean` · L94 `entries.map`
- `packages/core/src/business-terms.ts:99` · `businessTerms` · L109 `section.split` · L107 `split` · L109 `slice` · L111 `safeName` · L112 `Number` · L99 `string` · L109 `row` · L112 `name`
- `packages/core/src/business-terms.ts:123` · `matchedTerms` · L127 `text.indexOf` · L128 `text.charAt` · L132 `text.slice` · L132 `Math.max` · L141 `spans.sort` · L143 `matches.add` · L124 `termKey` · L129 `term.length`
- `packages/core/src/change-impact.ts:34` · `point`
- `packages/core/src/change-impact.ts:35` · `leaf` · L35 `s.split` · L35 `string` · L35 `at`
- `packages/core/src/change-impact.ts:36` · `none` · L36 `ChangeImpact`
- `packages/core/src/change-impact.ts:38` · `inspect` · L40 `stripCommentsPreserveLines` · L39 `toLowerCase` · L39 `path.extname` · L42 `clean.split` · L44 `source.split` · L47 `symbols.set` · L47 `symbols.get` · L41 `extractFileFacts`
- `packages/core/src/change-impact.ts:48` · `valid` · L49 `symbols.get` · L50 `facts.localLines` · L50 `d.line` · L51 `declarations.some` · L49 `d.symbol` · L50 `includes` · L51 `v.location` · L51 `d.location`
- `packages/core/src/change-impact.ts:59` · `localCalls` · L62 `indexed.filter` · L73 `line.matchAll` · L64 `functions.values` · L67 `signature.match` · L68 `body.matchAll` · L71 `blocked.add` · L72 `body.split` · L78 `functions.get` · topics: parameter
- `packages/core/src/change-impact.ts:89` · `typedUses` · L95 `params.set` · L103 `indexed.filter` · L115 `line.matchAll` · L120 `params.get` · L102 `paths.length` · L92 `indexed.map` · L94 `signature.matchAll` · L97 `body.matchAll` · topics: class resolve
- `packages/core/src/change-impact.ts:98` · `resolve` · L103 `indexed.filter` · L102 `paths.length` · L100 `params.has` · L101 `files.has` · L99 `get` · L100 `binding.name` · L101 `entry.file` · L101 `filter`
- `packages/core/src/change-impact.ts:126` · `chooseEntry` · L127 `indexed.filter` · L134 `task.match` · L127 `d.file` · L129 `explicit.length` · L131 `exact.length` · L134 `Set` · L126 `task` · L126 `string`
- `packages/core/src/change-impact.ts:142` · `impactForPage` · L166 `cache.set` · L174 `cache.get` · L165 `cache.size` · L169 `text.length` · L154 `indexed.some` · L165 `cache.has` · L184 `candidates.get` · L186 `candidates.set` · topics: check
- `packages/core/src/change-impact.ts:164` · `current` · L166 `cache.set` · L174 `cache.get` · L165 `cache.size` · L169 `text.length` · L165 `cache.has` · L165 `d.file` · L168 `read` · L168 `text`
- `packages/core/src/change-impact.ts:294` · `predictImpact` · L299 `task.trim` · L303 `vault.getCompiledSourceRoots` · L300 `task.length` · L307 `roots.length` · L302 `vault.listPages` · L306 `path.isAbsolute` · L300 `Error` · L302 `filter`
- `packages/core/src/change-impact.ts:321` · `read` · L324 `TextDecoder` · L324 `decode` · L321 `file` · L321 `string` · L323 `length` · L322 `snapshot` · L323 `current.data`
- `packages/core/src/codebase-analyzer.ts:21` · `readFileHeadUtf8` · L21 `maxBytes` · L22 `fs.openSync` · L28 `Math.min` · L29 `Buffer.allocUnsafe` · L33 `fs.closeSync` · L26 `Error` · L28 `stat.size` · L31 `toString`
- `packages/core/src/codebase-analyzer.ts:37` · `countLinesFast` · L41 `content.charCodeAt` · L40 `content.length` · L37 `string` · L37 `number` · L39 `count`
- `packages/core/src/codebase-analyzer.ts:141` · `resolveEffectiveRepoRoot` · L147 `fs.readdirSync` · L141 `inputDir` · L155 `IGNORED_DIRS.has` · L142 `path.join` · L154 `entry.isDirectory` · L155 `entry.name` · L155 `startsWith` · L166 `projectChildren.length` · topics: user directory evidence root
- `packages/core/src/codebase-analyzer.ts:173` · `analyzeCodebaseDeep` · L180 `path.resolve` · L199 `path.relative` · L212 `packageNameToModule.set` · L213 `moduleToPackageName.set` · L184 `resolveEffectiveRepoRoot` · L198 `rawFiles.length` · L201 `toLowerCase` · L210 `readFileHeadUtf8` · topics: file key
- `packages/core/src/codebase-analyzer.ts:255` · `collect` · L259 `stripCommentsPreserveLines` · L262 `sourceFiles.set` · L256 `createHash` · L263 `group.push` · L256 `update` · L257 `load` · L259 `extractFileFacts` · L260 `save`
- `packages/core/src/codebase-analyzer.ts:533` · `deriveModuleKey` · L533 `relPath` · L533 `string` · L534 `deriveAdaptiveModuleKey`
- `packages/core/src/codebase-analyzer.ts:541` · `stripCommentsPreserveLines` · L557 `quote.length` · L541 `maskStrings` · L555 `content.startsWith` · L598 `content.slice` · L598 `Math.max` · L547 `content.length` · L541 `string` · L542 `isHashLang` · topics: preserve string line count create
- `packages/core/src/codebase-analyzer.ts:628` · `extractSymbols` · L629 `stripCommentsPreserveLines` · L635 `item.trim` · L633 `clean.matchAll` · L638 `symbols.add` · L645 `Array.from` · L632 `symbols.size` · L634 `split` · L636 `replace`
- `packages/core/src/codebase-analyzer.ts:648` · `extractApiRoutes` · L649 `stripCommentsPreserveLines` · L648 `string` · L650 `extractLanguageApiRoutes`
- `packages/core/src/codebase-analyzer.ts:653` · `extractImports` · L654 `stripCommentsPreserveLines` · L658 `clean.matchAll` · L661 `imports.add` · L710 `Array.from` · L688 `matchAll` · L653 `string` · L656 `includes`
- `packages/core/src/codebase-analyzer.ts:713` · `resolveImportTargets` · L755 `fileSet.has` · L722 `dirname` · L801 `goModulePath.length` · L717 `fileSet` · L727 `packageNameToModule.entries` · L728 `imp.startsWith` · L729 `resolved.add` · L755 `candidates.find`
- `packages/core/src/codebase-analyzer.ts:851` · `computePageRank` · L852 `files.length` · L854 `files.map` · L857 `files.forEach` · L858 `modEntryIdx.get` · L861 `modEntryIdx.set` · L865 `Array.from` · L870 `target.startsWith` · L870 `target.slice`
- `packages/core/src/codebase-analyzer.ts:902` · `safeMermaidId` · L904 `createHash` · L903 `raw.replace` · L903 `slice` · L904 `update` · L902 `prefix` · L902 `string` · L904 `hash` · L904 `digest`
- `packages/core/src/codebase-analyzer.ts:908` · `escapeMermaidLabel` · L910 `replace` · L913 `trim` · L908 `string`
- `packages/core/src/codebase-analyzer.ts:916` · `escapeMermaidParticipant` · L918 `replace` · L921 `trim` · L916 `string`
- `packages/core/src/codebase-analyzer.ts:924` · `buildArchitectureMermaid` · L942 `m.fileCount` · L930 `modules.slice` · L938 `lines.push` · L951 `edges.filter` · L951 `modSet.has` · L953 `validEdges.slice` · L958 `Math.min` · L963 `lines.join`
- `packages/core/src/codebase-analyzer.ts:966` · `buildExecutionSequenceMermaid` · L971 `modules.slice` · L980 `lines.push` · L983 `edges.filter` · L983 `modSet.has` · L985 `relEdges.slice` · L1001 `lines.join` · L972 `top.length` · L973 `escapeMermaidLabel`
- `packages/core/src/codebase-analyzer.ts:1004` · `buildModuleMermaid` · L1021 `topFiles.slice` · L1013 `lines.push` · L1015 `dependedBy.slice` · L1018 `dependsOn.slice` · L1026 `lines.join` · L1022 `path.posix` · L1022 `f.relPath` · L1005 `modKey`
- `packages/core/src/codebase-analyzer.ts:1029` · `extractQuickStartFromReadme` · L1048 `line.trim` · L1056 `line.match` · L1030 `readme.split` · L1041 `buffer.join` · L1051 `buffer.push` · L1082 `Array.from` · L1082 `readme.matchAll` · L1085 `codeBlocks.join`
- `packages/core/src/codebase-analyzer.ts:1040` · `flush` · L1041 `buffer.join` · L1041 `trim` · L1041 `text` · L1043 `buffer` · L1042 `sections.push` · L1044 `capturingLevel`
- `packages/core/src/codebase-analyzer.ts:1092` · `extractOverviewFromReadme` · L1116 `rawLine.trim` · L1148 `introParagraphs.slice` · L1151 `cut.lastIndexOf` · L1128 `introParagraphs.length` · L1099 `stripped.split` · L1112 `introParagraphs.push` · L1123 `trimmed.replace` · L1140 `trimmed.startsWith` · topics: row query get
- `packages/core/src/codebase-analyzer.ts:1105` · `flushPara` · L1112 `introParagraphs.push` · L1106 `replace` · L1106 `trim` · L1108 `joined.length` · L1106 `currentPara.join` · L1110 `test` · L1107 `currentPara`
- `packages/core/src/codebase-analyzer.ts:1155` · `buildCompactExcerpt` · L1158 `lines.slice` · L1155 `maxChars` · L1156 `content.split` · L1158 `slice` · L1155 `string` · L1155 `number` · L1158 `join`
- `packages/core/src/codebase-analyzer.ts:1161` · `walkFilesStratified` · L1164 `fs.readdirSync` · L1171 `name.startsWith` · L1171 `TIER0_CORE_ROOTS.has` · L1171 `TIER1_EXTENSION_ROOTS.has` · L1183 `IGNORED_DIRS.has` · L1185 `path.join` · L1186 `entry.isDirectory` · L1172 `sort`
- `packages/core/src/codebase-analyzer.ts:1170` · `tierFor` · L1171 `name.startsWith` · L1171 `TIER0_CORE_ROOTS.has` · L1171 `TIER1_EXTENSION_ROOTS.has` · L1170 `name` · L1170 `string` · topics: root directory
- `packages/core/src/codebase-analyzer.ts:1195` · `walkFiles` · L1204 `fs.readdirSync` · L1211 `IGNORED_DIRS.has` · L1213 `path.join` · L1214 `entry.isDirectory` · L1210 `entry.name` · L1210 `startsWith` · L1196 `dir` · L1196 `string`
- `packages/core/src/codebase-analyzer.ts:1236` · `analyzeGitDiffDrift` · L1241 `path.resolve` · L1293 `changedFiles.filter` · L1241 `resolveEffectiveRepoRoot` · L1252 `process.env` · L1251 `maxBuffer` · L1296 `IGNORED_DIRS.has` · L1259 `baseRef.trim` · L1260 `cleanRef.startsWith` · topics: file
- `packages/core/src/codebase-analyzer.ts:1246` · `runGit` · L1252 `process.env` · L1251 `maxBuffer` · L1247 `execFileSync` · L1246 `string` · L1248 `encoding` · L1250 `timeout` · L1252 `env`
- `packages/core/src/codebase-analyzer.ts:1312` · `escapeRe` · L1312 `s.replace` · L1312 `string`
- `packages/core/src/codebase-analyzer.ts:1313` · `titleMatchesExactModule` · L1315 `escapeRe` · L1313 `lowerTitle` · L1313 `string` · L1313 `modLower` · L1313 `boolean` · L1316 `re.test` · L1315 `RegExp`
- `packages/core/src/credentials.ts:57` · `getDefaultCredentialsPath` · L57 `string` · L58 `path.join` · L58 `os.homedir`
- `packages/core/src/credentials.ts:61` · `maskApiKey` · L62 `trim` · L64 `trimmed.length` · L61 `string` · L61 `key`
- `packages/core/src/credentials.ts:68` · `loadSavedCredentials` · L82 `parsed.baseUrl` · L93 `parsed.updatedAt` · L69 `filePath` · L73 `fs.readFileSync` · L74 `JSON.parse` · L75 `Array.isArray` · L76 `parsed.provider` · L81 `parsed.model`
- `packages/core/src/credentials.ts:100` · `toPublicSavedCredentials` · L102 `filePath` · L115 `creds.baseUrl` · L116 `Boolean` · L120 `creds.updatedAt` · L115 `baseUrl` · L120 `updatedAt` · L113 `creds.provider` · L114 `creds.model`
- `packages/core/src/credentials.ts:129` · `saveUserCredentials` · L165 `path.dirname` · L155 `input.baseUrl` · L131 `filePath` · L174 `fs.writeFileSync` · L133 `input.provider` · L134 `Error` · L143 `trim` · L154 `input.model` · topics: write user permission directory
- `packages/core/src/demo.ts:52` · `buildAiResearchBundle` · L56 `commitMessage` · L55 `vaultName` · L60 `title` · L61 `category` · L52 `DemoVaultLang` · L52 `DemoSeedBundle`
- `packages/core/src/demo.ts:532` · `buildCodebaseWikiBundle` · L536 `commitMessage` · L535 `vaultName` · L540 `title` · L541 `category` · L532 `DemoVaultLang` · L532 `DemoSeedBundle`
- `packages/core/src/demo.ts:955` · `syncDemoVaultLanguage` · L965 `fs.readFileSync` · L990 `fs.writeFileSync` · L960 `vault.rootDir` · L1004 `matchingDemoPending.length` · L965 `firstLine` · L984 `configPath` · L960 `path.join` · L987 `JSON.parse` · topics: request connect user date
- `packages/core/src/demo.ts:1075` · `seedDemoVault` · L1076 `targetDir` · L1076 `string` · L1083 `vault.reindex` · L1081 `syncDemoVaultLanguage` · L1077 `DemoVaultKind` · L1078 `DemoVaultLang` · L1079 `KolvVault`
- `packages/core/src/diff.ts:12` · `computeLineDiff` · L13 `oldText.replace` · L14 `newText.replace` · L16 `oldLines.length` · L12 `oldText` · L29 `oldLines.map` · L81 `Array.from` · L13 `split` · L17 `newLines.length` · topics: line
- `packages/core/src/discovery.ts:72` · `countRelevantFilesFast` · L85 `SKIP_DIRS.has` · L79 `fs.readdirSync` · L89 `toLowerCase` · L86 `entry.isDirectory` · L87 `path.join` · L89 `path.extname` · L85 `entry.name` · L85 `startsWith` · topics: file read max count
- `packages/core/src/discovery.ts:75` · `walk` · L85 `SKIP_DIRS.has` · L79 `fs.readdirSync` · L89 `toLowerCase` · L76 `maxCount` · L86 `entry.isDirectory` · L87 `path.join` · L88 `entry.isFile` · L89 `path.extname`
- `packages/core/src/discovery.ts:98` · `safeRealpath` · L102 `path.resolve` · L98 `string` · L100 `fs.realpathSync` · L100 `native`
- `packages/core/src/discovery.ts:106` · `dedupKey` · L108 `canon.toLowerCase` · L108 `process.platform` · L106 `string` · L107 `safeRealpath`
- `packages/core/src/discovery.ts:111` · `readObsidianRegisteredVaults` · L116 `process.env` · L114 `path.join` · L122 `fs.readFileSync` · L123 `JSON.parse` · L128 `Object.values` · L113 `process.platform` · L126 `parsed.vaults` · L129 `entry.path`
- `packages/core/src/discovery.ts:141` · `isGitRepoDir` · L143 `path.join` · L141 `string` · L141 `boolean` · L143 `fs.existsSync` · L141 `dir`
- `packages/core/src/discovery.ts:149` · `dirMtimeMs` · L151 `path.join` · L149 `string` · L149 `number` · L152 `fs.existsSync` · L152 `fs.statSync` · L149 `dir` · L151 `gitHead` · L152 `mtimeMs`
- `packages/core/src/discovery.ts:164` · `discoverLocalSources` · L169 `includeUserFolders` · L165 `string` · L166 `homeDir` · L167 `extraRoots` · L168 `maxGitRepos` · L168 `number` · L169 `boolean` · topics: read directory download
- `packages/core/src/discovery.ts:177` · `addCandidate` · L178 `item.path` · L179 `dedupKey` · L177 `item` · L179 `key` · L183 `path` · L180 `seen.has` · L181 `seen.add` · L183 `candidates.push`
- `packages/core/src/embeddings.ts:46` · `tokenizeMixed` · L47 `text.toLowerCase` · L48 `lowered.matchAll` · L48 `Array.from` · L53 `replace` · L58 `split` · L59 `filter` · L59 `t.length` · L61 `specialTech.length` · topics: split blend query space preserve char token
- `packages/core/src/embeddings.ts:68` · `computeLocalSemanticVector` · L74 `TOKEN_TO_GROUP.get` · L93 `token.slice` · L70 `tokenizeMixed` · L73 `addHash` · L80 `token.length` · L69 `Float32Array` · L102 `normalizeVector` · L68 `text` · topics: token char binary
- `packages/core/src/embeddings.ts:105` · `addHash` · L108 `feature.charCodeAt` · L107 `feature.length` · L111 `vec.length` · L105 `string` · L105 `number` · L109 `Math.imul`
- `packages/core/src/embeddings.ts:118` · `normalizeVector` · L122 `Number.isFinite` · L120 `vec.length` · L128 `Math.sqrt` · L119 `normSq`
- `packages/core/src/embeddings.ts:135` · `cosineSimilarity` · L143 `Number.isFinite` · L136 `a.length` · L136 `b.length` · L135 `number` · L148 `Math.sqrt` · L138 `normA` · L139 `normB`
- `packages/core/src/embeddings.ts:154` · `safeTruncate` · L157 `text.charCodeAt` · L160 `text.slice` · L155 `text.length` · L154 `maxChars` · L154 `text` · L154 `string` · L154 `number` · L156 `end`
- `packages/core/src/embeddings.ts:163` · `isValidFiniteNumberArray` · L164 `arr.length` · L164 `Array.isArray` · L164 `arr.every` · L164 `Number.isFinite` · L163 `number`
- `packages/core/src/embeddings.ts:181` · `parseOptionalHttpUrl` · L184 `raw.trim` · L182 `trim` · L185 `parsed.protocol` · L181 `string` · L184 `URL`
- `packages/core/src/embeddings.ts:192` · `resolveEmbeddingConfig` · L204 `process.env` · L206 `parseOptionalHttpUrl` · L215 `toLowerCase` · L239 `rawModel.replace` · L211 `Boolean` · L212 `trim` · L214 `runtimeUrl.origin` · L243 `toString`
- `packages/core/src/embeddings.ts:258` · `embedText` · L263 `resolveEmbeddingConfig` · L268 `resolved.baseUrl` · L281 `isValidFiniteNumberArray` · L276 `AbortSignal.timeout` · L282 `Float32Array.from` · L264 `resolved.provider` · L268 `replace` · L269 `fetch` · topics: open hash
- `packages/core/src/function-revision.ts:7` · `parser` · L11 `extension.startsWith` · L11 `extension.endsWith` · L8 `load` · L12 `filter` · L7 `string` · L14 `parser.configure` · L13 `join`
- `packages/core/src/function-revision.ts:26` · `enclosing` · L27 `AttributeItem` · L27 `name` · L27 `node.parent` · L27 `test` · L26 `SyntaxNode` · L27 `ExportDeclaration` · L27 `DecoratedStatement`
- `packages/core/src/function-revision.ts:35` · `fingerprint` · L36 `createHash` · L39 `source.slice` · L40 `digest.update` · L36 `update` · L39 `trim` · L43 `iterate` · L46 `n.name` · L35 `string` · topics: text indent space token
- `packages/core/src/function-revision.ts:38` · `gap` · L39 `source.slice` · L40 `digest.update` · L39 `trim` · L38 `end` · L38 `number` · L39 `text` · L40 `JSON.stringify`
- `packages/core/src/function-revision.ts:70` · `functionRevisions` · L71 `cache.get` · L70 `fileHash` · L77 `source.slice` · L82 `tree.iterate` · L100 `n.getChild` · L104 `n.getChildren` · L118 `owner.getChild` · L130 `declaration.getChildren`
- `packages/core/src/function-revision.ts:77` · `text` · L77 `source.slice` · L77 `n.from` · L77 `n.to` · L77 `SyntaxNode`
- `packages/core/src/index-db.ts:15` · `contentHash` · L16 `createHash` · L16 `update` · L16 `slice` · L15 `text` · L15 `string` · L16 `digest`
- `packages/core/src/index-db.ts:24` · `buildPageEmbedText` · L25 `title` · L25 `string` · topics: text hash cache template
- `packages/core/src/index-db.ts:33` · `escapeLike` · L34 `s.replace` · L33 `string`
- `packages/core/src/index-db.ts:37` · `normalizeLimit` · L38 `Number.isFinite` · L40 `Math.min` · L40 `Math.floor` · L37 `number` · L37 `limit`
- `packages/core/src/index-db.ts:47` · `KolvIndexDB.constructor` · L54 `this.initSchema` · L53 `Boolean` · L53 `get` · L57 `close` · L47 `dbPath` · L47 `string` · L48 `this.db` · L48 `DatabaseSync`
- `packages/core/src/index-db.ts:65` · `KolvIndexDB.initSchema` · L66 `this.db` · L66 `exec` · L106 `this.hasFts5`
- `packages/core/src/ingestors.ts:72` · `sha256` · L73 `createHash` · L73 `update` · L73 `slice` · L72 `string` · L73 `digest`
- `packages/core/src/ingestors.ts:80` · `isBlockedIp` · L85 `Number.isInteger` · L81 `toLowerCase` · L105 `parseInt` · L81 `rawIp.trim` · L84 `ip.split` · L97 `ip.startsWith` · L101 `ip.match` · L81 `replace` · topics: check range
- `packages/core/src/ingestors.ts:114` · `assertSafeHttpUrl` · L125 `parsed.hostname` · L129 `host.endsWith` · L121 `parsed.protocol` · L125 `toLowerCase` · L145 `dns.lookup` · L119 `Error` · L125 `replace` · L149 `addresses.length`
- `packages/core/src/ingestors.ts:160` · `readFilePrefixUtf8` · L160 `maxBytes` · L161 `fs.openSync` · L164 `Math.min` · L165 `Buffer.allocUnsafe` · L169 `fs.closeSync` · L164 `stat.size` · L167 `toString` · L160 `filePath`
- `packages/core/src/ingestors.ts:173` · `ingestInput` · L198 `rawVal.replace` · L242 `path.resolve` · L180 `trimEnd` · L195 `input.filename` · L196 `toLowerCase` · L207 `buf.byteLength` · L252 `resolveEffectiveRepoRoot` · L195 `path.basename`
- `packages/core/src/ingestors.ts:279` · `ingestFile` · L280 `toLowerCase` · L290 `readFilePrefixUtf8` · L280 `path.extname` · L281 `path.basename` · L287 `fs.readFileSync` · L297 `raw.slice` · L284 `stat.size` · L285 `Error`
- `packages/core/src/ingestors.ts:301` · `ingestPdfBuffer` · L306 `buf.byteLength` · L329 `pageList.length` · L310 `getDocumentProxy` · L314 `Array.isArray` · L307 `Error` · L309 `Uint8Array` · L309 `buf.byteOffset` · L313 `extractText`
- `packages/core/src/ingestors.ts:350` · `ingestSmartUrl` · L352 `parsed.hostname` · L353 `parsed.pathname` · L383 `parsed.searchParams` · L359 `owner.toLowerCase` · L352 `toLowerCase` · L365 `pathSegs.length` · L359 `RESERVED_GITHUB_PATHS.has` · L351 `assertSafeHttpUrl` · topics: url check first host name path parse
- `packages/core/src/ingestors.ts:415` · `safeFetchBytes` · L421 `options.maxRedirects` · L430 `validated.toString` · L419 `options.timeoutMs` · L420 `options.maxBytes` · L424 `setTimeout` · L429 `assertSafeHttpUrl` · L435 `options.headers` · L452 `toLowerCase` · topics: redirect check byte timeout connect header response stream
- `packages/core/src/ingestors.ts:502` · `safeFetchJson` · L503 `maxBytes` · L505 `byteLength` · L505 `Buffer.from` · L506 `JSON.parse` · L503 `safeFetchBytes` · L504 `res.status` · L505 `res.bytes` · L505 `toString`
- `packages/core/src/ingestors.ts:509` · `ingestGitHubPrOrIssue` · L575 `item.merged_at` · L517 `process.env` · L544 `Array.isArray` · L517 `headers.Authorization` · L519 `encodeURIComponent` · L531 `created_at` · L532 `merged_at` · L535 `Error`
- `packages/core/src/ingestors.ts:597` · `ingestGitHubRepo` · L599 `process.env` · L622 `Buffer.from` · L634 `Array.isArray` · L664 `meta.stargazers_count` · L599 `headers.Authorization` · L601 `encodeURIComponent` · L605 `full_name` · L608 `stargazers_count`
- `packages/core/src/ingestors.ts:672` · `extractBalancedJsonObject` · L681 `maxEnd` · L673 `source.indexOf` · L681 `Math.min` · L702 `source.slice` · L675 `marker.length` · L681 `source.length` · L672 `string` · L675 `start` · topics: start response fail string value
- `packages/core/src/ingestors.ts:709` · `ingestYouTube` · L739 `capUrl.hostname` · L740 `capUrl.toString` · L711 `safeFetchBytes` · L739 `capUrl.protocol` · L739 `toLowerCase` · L713 `maxBytes` · L716 `byteLength` · L718 `titleMatch`
- `packages/core/src/ingestors.ts:796` · `ingestBilibili` · L811 `Error` · L813 `payload.code` · L818 `trim` · L818 `d.title` · L832 `filter` · L796 `async` · L796 `string` · L796 `url`
- `packages/core/src/ingestors.ts:849` · `stripHtmlBlockLinear` · L862 `openToken.length` · L871 `closeToken.length` · L850 `html.toLowerCase` · L857 `lower.indexOf` · L851 `openToken` · L852 `closeToken` · L859 `html.slice` · L856 `html.length` · topics: name
- `packages/core/src/ingestors.ts:877` · `stripHtmlCommentsLinear` · L881 `html.indexOf` · L883 `html.slice` · L880 `html.length` · L877 `string` · L881 `start` · L887 `end`
- `packages/core/src/ingestors.ts:894` · `stripTagsLinear` · L897 `input.length` · L894 `input` · L894 `string` · L896 `inTag`
- `packages/core/src/ingestors.ts:911` · `extractTextFromHtml` · L918 `cleaned.toLowerCase` · L919 `lower.indexOf` · L919 `titleOpen` · L921 `titleStart` · L922 `titleClose` · L924 `cleaned.slice` · L912 `stripHtmlCommentsLinear` · L914 `stripHtmlBlockLinear`
- `packages/core/src/ingestors.ts:940` · `ingestGenericUrl` · L977 `parsed.pathname` · L978 `parsed.hostname` · L970 `rawText.slice` · L972 `text.match` · L941 `safeFetchBytes` · L941 `maxBytes` · L966 `byteLength` · L948 `path.basename`
- `packages/core/src/ingestors.ts:1013` · `ingestCodebase` · L1024 `analysis.rootPath` · L1023 `analysis.repoName` · L1026 `analysis.renderedSnapshot` · L1014 `repoDir` · L1014 `string` · L1015 `explicitTitle` · L1017 `cache` · L1017 `SourceCache`
- `packages/core/src/ingestors.ts:1031` · `walkFiles` · L1035 `fs.readdirSync` · L1042 `IGNORED_DIRS.has` · L1044 `path.join` · L1045 `entry.isDirectory` · L1041 `entry.name` · L1041 `startsWith` · L1031 `dir` · L1031 `string`
- `packages/core/src/ingestors.ts:1066` · `decodeEntities` · L1068 `named.toLowerCase` · L1067 `text.replace` · L1070 `Number.isInteger` · L1072 `String.fromCodePoint` · L1069 `parseInt` · L1066 `text` · L1066 `string` · L1067 `match` · topics: decode
- `packages/core/src/language-profiles.ts:16` · `detectLanguageFamily` · L17 `ext.toLowerCase` · L16 `string` · L18 `includes` · L16 `LanguageFamily`
- `packages/core/src/language-profiles.ts:63` · `isTestFilePath` · L65 `norm.toLowerCase` · L67 `base.toLowerCase` · L64 `relPath.replace` · L63 `string` · L63 `boolean` · L65 `lower` · L67 `lowerBase` · L80 `i.test` · topics: file
- `packages/core/src/language-profiles.ts:99` · `isNonProductionFile` · L100 `relPath.replace` · L101 `norm.toLowerCase` · L106 `lower.endsWith` · L120 `lower.startsWith` · L102 `path.posix` · L104 `isTestFilePath` · L99 `relPath` · L99 `string` · topics: config metric
- `packages/core/src/language-profiles.ts:148` · `detectRepoDisplayName` · L158 `fs.readFileSync` · L172 `text.match` · L213 `text.replace` · L148 `resolvedRoot` · L149 `path.basename` · L156 `path.join` · L158 `JSON.parse` · L214 `withoutParent.match` · topics: resolve name directory
- `packages/core/src/language-profiles.ts:250` · `deriveAdaptiveModuleKey` · L251 `relPath.replace` · L255 `segs.findIndex` · L275 `CONTAINER_TOP_DIRS.has` · L265 `segs.slice` · L269 `afterLang.slice` · L251 `split` · L251 `filter` · L252 `segs.length` · topics: key command
- `packages/core/src/language-profiles.ts:292` · `extractLanguageSymbols` · L296 `name.length` · L298 `found.add` · L346 `Array.from` · L346 `found.size` · L292 `string` · L292 `limit` · L295 `add` · L295 `name`
- `packages/core/src/language-profiles.ts:295` · `add` · L296 `name.length` · L295 `name` · L295 `string` · L298 `found.add` · L297 `test`
- `packages/core/src/language-profiles.ts:385` · `extractLanguageBoundaryLines` · L399 `skipPrefixes.some` · L399 `trimmed.startsWith` · L395 `lines.length` · L396 `trim` · L404 `trimmed.length` · L406 `hits.length` · L386 `string` · L388 `limit` · topics: line number fail timeout file
- `packages/core/src/language-profiles.ts:416` · `extractLanguageApiRoutes` · L451 `routes.add` · L452 `Array.from` · L452 `routes.size` · L416 `string` · L416 `limit` · L449 `RegExpExecArray` · L422 `patterns.push` · L450 `re.exec`
- `packages/core/src/language-profiles.ts:462` · `buildLanguageAwareExcerpt` · L514 `lines.slice` · L470 `lines.length` · L462 `maxLines` · L470 `Math.min` · L491 `t.startsWith` · L497 `t.slice` · L498 `t.indexOf` · L507 `skipPrefixes.some` · topics: drop header start
- `packages/core/src/learn-from-test.ts:15` · `hash` · L15 `createHash` · L15 `update` · L15 `string` · L15 `digest`
- `packages/core/src/learn-from-test.ts:19` · `changedBinding` · L24 `old.length` · L25 `toLowerCase` · L29 `createHash` · L25 `path.extname` · L32 `before.get` · L38 `decoder.decode` · L40 `a.slice` · L40 `b.slice` · topics: version byte preserve file
- `packages/core/src/learn-from-test.ts:48` · `inferCode` · L64 `files.length` · L49 `path.join` · L50 `Error` · L61 `toString` · L62 `split` · L63 `filter` · L48 `root` · L48 `string`
- `packages/core/src/learn-from-test.ts:68` · `checkedName` · L71 `value.length` · L75 `Error` · L68 `value` · L68 `string` · L72 `key` · L72 `i.test`
- `packages/core/src/learn-from-test.ts:81` · `run` · L83 `process.execPath` · L93 `process.env` · L113 `checkedName` · L90 `maxBuffer` · L113 `label.replace` · L83 `process.platform` · L96 `replace` · L96 `trim` · topics: command line session
- `packages/core/src/learn-from-test.ts:128` · `learnFromTest` · L129 `verify` · L128 `LearnTestOptions` · L128 `KolvVault`
- `packages/core/src/learn-from-test.ts:132` · `testSlug` · L133 `hash` · L133 `slice` · L132 `root` · L132 `string` · L132 `LessonConditions` · L133 `JSON.stringify`
- `packages/core/src/learn-from-test.ts:138` · `recheckLesson` · L159 `prior.files` · L140 `vault.getPage` · L141 `readLesson` · L145 `prior.bindings` · L146 `prior.regression` · L147 `prior.when` · L149 `Error` · L150 `verify` · topics: user name file
- `packages/core/src/learn-from-test.ts:165` · `verify` · L170 `options.root` · L175 `options.code` · L176 `code.length` · L178 `vault.lessonCodeRevision` · L181 `binding.split` · L185 `revisions.set` · L194 `to.split` · L210 `label.slice`
- `packages/core/src/learn-from-test.ts:177` · `capture` · L178 `vault.lessonCodeRevision` · L181 `binding.split` · L185 `revisions.set` · L194 `to.split` · L184 `Error` · L179 `string` · L180 `code` · L181 `key`
- `packages/core/src/learn-from-test.ts:222` · `existing` · L222 `vault.getProposal` · L222 `key`
- `packages/core/src/lesson-code.ts:11` · `regressionTest` · L17 `file.split` · L18 `isTestFilePath` · L12 `test.split` · L17 `p.startsWith` · L15 `test.length` · L11 `string` · L12 `file` · L13 `test`
- `packages/core/src/lesson-code.ts:32` · `indexedRoots` · L36 `path.isAbsolute` · L41 `symbols.set` · L43 `result.get` · L44 `result.set` · L36 `filter` · L37 `split` · L38 `parseDeclaration` · L40 `Set` · topics: unique index
- `packages/core/src/lesson-code.ts:52` · `snapshot` · L78 `createHash` · L53 `path.join` · L61 `fs.openSync` · L68 `before.isFile` · L69 `Buffer.alloc` · L70 `fs.readSync` · L85 `fs.closeSync` · L58 `isFile`
- `packages/core/src/lesson-code.ts:91` · `codeRevisions` · L103 `indexed.get` · L120 `failed.add` · L104 `roots.size` · L111 `toLowerCase` · L115 `createHash` · L92 `indexedRoots` · L98 `binding.indexOf` · L99 `binding.slice` · topics: read byte file
- `packages/core/src/lesson-code.ts:97` · `revision` · L103 `indexed.get` · L120 `failed.add` · L102 `indexedRoots` · L104 `roots.size` · L111 `toLowerCase` · L115 `createHash` · L98 `binding.indexOf` · L99 `binding.slice`
- `packages/core/src/lesson-code.ts:128` · `regression` · L140 `stripCommentsPreserveLines` · L165 `index.get` · L130 `code.length` · L138 `toLowerCase` · L131 `seen.get` · L135 `visited.add` · L138 `path.extname` · L140 `modules.set`
- `packages/core/src/lesson-code.ts:134` · `read` · L140 `stripCommentsPreserveLines` · L138 `toLowerCase` · L135 `visited.add` · L138 `path.extname` · L139 `seen.get` · L140 `modules.set` · L142 `modules.get` · L136 `visited.size`
- `packages/core/src/lesson-conditions.ts:7` · `parseConditions` · L26 `text.trim` · L25 `text.length` · L13 `Array.isArray` · L14 `Object.getPrototypeOf` · L33 `entries.sort` · L9 `Error` · L18 `entries.length` · L7 `value`
- `packages/core/src/lesson-conditions.ts:9` · `invalid` · L9 `Error`
- `packages/core/src/lesson-conditions.ts:38` · `extractCall` · L52 `task.slice` · L43 `start.index` · L44 `task.length` · L38 `task` · L38 `string` · L39 `start` · L42 `quote` · L43 `left` · topics: text search name key value condition
- `packages/core/src/lesson-conditions.ts:62` · `lessonQuery` · L63 `parseConditions` · L67 `suffix.index` · L67 `raw.slice` · L68 `raw.replace` · L90 `seen.add` · L67 `trim` · L81 `slice` · L83 `split` · topics: suffix name line
- `packages/core/src/lesson-conditions.ts:101` · `lessonConditions` · L103 `parseConditions` · L105 `Error` · L101 `string` · L102 `exec` · L104 `when.call` · L101 `LessonConditions` · topics: record
- `packages/core/src/lesson-conditions.ts:109` · `sameConditions` · L112 `Object.keys` · L112 `length` · L113 `key` · L113 `value` · L113 `Object.entries` · L113 `Object.hasOwn` · L113 `every` · L109 `LessonConditions`
- `packages/core/src/living-knowledge.ts:25` · `hash` · L25 `createHash` · L25 `update` · L25 `string` · L25 `digest`
- `packages/core/src/living-knowledge.ts:26` · `safe` · L28 `replace` · L29 `trim` · L26 `string`
- `packages/core/src/living-knowledge.ts:34` · `phases` · L34 `string` · L35 `default` · L35 `i.test`
- `packages/core/src/living-knowledge.ts:45` · `parseAssertion` · L45 `text` · L45 `string` · L47 `value` · L46 `standalone.exec` · L53 `i.test` · L58 `sentence.exec` · L61 `u.exec` · L62 `i.exec` · topics: environment evidence value
- `packages/core/src/living-knowledge.ts:71` · `extractStatements` · L74 `text.slice` · L79 `row.startsWith` · L82 `row.length` · L75 `raw.trim` · L74 `split` · L84 `replace` · L87 `trim` · L88 `parseAssertion` · topics: quote text
- `packages/core/src/living-knowledge.ts:114` · `statementSection` · L116 `facts.length` · L123 `f.line` · L131 `f.value` · L114 `text` · L114 `string` · L114 `boolean` · L126 `default` · L120 `facts.map`
- `packages/core/src/living-knowledge.ts:136` · `pageEvidence` · L152 `section.split` · L151 `split` · L155 `Number` · L152 `row` · L155 `line` · L142 `m.test` · L137 `p.tags` · L137 `includes`
- `packages/core/src/living-knowledge.ts:161` · `refines` · L166 `specific.startsWith` · L161 `key` · L161 `string` · L163 `test` · topics: lower prefix match value version
- `packages/core/src/living-knowledge.ts:170` · `statusConflicts` · L173 `pages.find` · L178 `byTopic.set` · L179 `byTopic.get` · L189 `matches.find` · L207 `conflicts.set` · L217 `conflicts.values` · L171 `parseFrontmatter` · L172 `pageEvidence`
- `packages/core/src/living-knowledge.ts:184` · `describe` · L184 `e.value` · L184 `e.phase` · L184 `e.topic`
- `packages/core/src/living-knowledge.ts:232` · `revision` · L233 `hash` · L234 `page.title` · L234 `replace` · L234 `trim` · L234 `JSON.stringify` · L234 `page.sources` · L234 `page.sourceRevision` · L234 `page.body`
- `packages/core/src/living-knowledge.ts:250` · `validAlias` · L250 `string` · L251 `u.test` · L251 `safe`
- `packages/core/src/living-knowledge.ts:253` · `readLesson` · L275 `row.startsWith` · L277 `row.slice` · L277 `parseConditions` · L285 `files.length` · L258 `body.trim` · L272 `files.push` · L277 `JSON.parse` · L255 `replace`
- `packages/core/src/living-knowledge.ts:305` · `proposeLesson` · L305 `input` · L305 `LessonInput` · L306 `stageLesson` · L305 `KolvVault`
- `packages/core/src/living-knowledge.ts:309` · `stageLesson` · L328 `input.verification` · L329 `input.agentName` · L337 `evidence.length` · L337 `code.length` · L320 `s.trim` · L335 `Array.isArray` · L348 `vault.getPage` · L361 `vault.lessonCodeRevision`
- `packages/core/src/living-knowledge.ts:319` · `field` · L320 `s.trim` · L320 `s.length` · L321 `Error` · L319 `string` · L319 `number` · L320 `test` · L322 `safe`
- `packages/core/src/living-knowledge.ts:415` · `checkLesson` · L424 `parseFrontmatter` · L425 `readLesson` · L432 `Error` · L436 `sameConditions` · L437 `lesson.files` · L437 `staged.files` · L416 `string` · L420 `CodeRevision`
- `packages/core/src/living-knowledge.ts:443` · `matchesRegression` · L443 `CodeRevision` · L443 `code` · L443 `string` · L444 `JSON.stringify` · L444 `revisionFor.regression` · L444 `expected.test` · L443 `revisionFor`
- `packages/core/src/living-knowledge.ts:446` · `isFresh` · L459 `pages.find` · L451 `lesson.files` · L455 `f.file` · L446 `string` · L446 `CodeRevision` · L451 `file` · L460 `blocked.has` · L449 `lesson.regression`
- `packages/core/src/living-knowledge.ts:476` · `unique` · L477 `items.map` · L477 `normalize` · L477 `e.value` · L477 `values` · L477 `Map`
- `packages/core/src/living-knowledge.ts:480` · `knowledgeState` · L500 `groups.set` · L501 `groups.get` · L507 `asserted.filter` · L518 `defaults.length` · L519 `values.length` · L491 `bySlug.get` · L493 `reviewing.add` · L494 `blocked.add`
- `packages/core/src/living-knowledge.ts:607` · `relevant` · L614 `text.replace` · L624 `keys.length` · L612 `text.includes` · L615 `part.replace` · L622 `s.match` · L624 `keys.every` · L608 `normalize` · L620 `t.length`
- `packages/core/src/living-knowledge.ts:611` · `contains` · L614 `text.replace` · L612 `text.includes` · L615 `part.replace` · L611 `text` · L611 `string` · L613 `i.test` · L614 `includes`
- `packages/core/src/living-knowledge.ts:622` · `words` · L622 `s.match` · L622 `string`
- `packages/core/src/living-knowledge.ts:629` · `references` · L634 `names.add` · L641 `token.endsWith` · L641 `token.slice` · L648 `word.slice` · L648 `word.indexOf` · L653 `word.split` · L659 `word.length` · L633 `binding.slice` · topics: match case name
- `packages/core/src/living-knowledge.ts:665` · `recall` · L677 `named.filter` · L684 `byCode.length` · L675 `all.filter` · L684 `identified.filter` · L684 `byCode.includes` · L666 `lessonQuery` · L668 `filter` · L668 `slice`
- `packages/core/src/living-knowledge.ts:674` · `matchesAlias` · L674 `normalize` · L674 `string` · L674 `terms.has`
- `packages/core/src/living-knowledge.ts:753` · `recallKnowledge` · L755 `task` · L755 `string` · L756 `channel` · L756 `RecallChannel` · L757 `RecallOptions` · L754 `KolvVault` · L758 `FullRecall`
- `packages/core/src/living-knowledge.ts:759` · `recallKnowledge` · L761 `task` · L761 `string` · L762 `channel` · L762 `RecallChannel` · L763 `RecallOptions` · L760 `KolvVault` · L764 `BriefRecall`
- `packages/core/src/living-knowledge.ts:765` · `recallKnowledge` · L767 `task` · L767 `string` · L768 `channel` · L768 `RecallChannel` · L769 `RecallOptions` · L766 `KolvVault` · L770 `BriefRecall` · L770 `FullRecall`
- `packages/core/src/living-knowledge.ts:771` · `recallKnowledge` · L779 `recordLookup` · L779 `vault.rootDir` · L785 `evidence.length` · L778 `options.when` · L781 `options.details` · L790 `listProposals` · L792 `p.oldContent` · L793 `parseFrontmatter`
- `packages/core/src/living-knowledge.ts:814` · `knowledgeLines` · L899 `values.slice` · L884 `t.defaultValue` · L816 `report.conditionMismatch` · L817 `report.requiredKeys` · L828 `hint.file` · L840 `Set` · L841 `t.evidence` · L842 `filter`
- `packages/core/src/living-knowledge.ts:838` · `cite` · L838 `e.line` · L838 `e.slug`
- `packages/core/src/llm-client.ts:31` · `safeTruncate` · L34 `text.charCodeAt` · L36 `text.slice` · L32 `text.length` · L31 `maxChars` · L31 `text` · L31 `string` · L31 `number` · L33 `end`
- `packages/core/src/llm-client.ts:39` · `sanitizeErrorMessage` · L40 `raw.replace` · L42 `msg.split` · L39 `string` · L42 `join`
- `packages/core/src/llm-client.ts:51` · `formatFriendlyLlmError` · L79 `clean.match` · L57 `sanitizeErrorMessage` · L57 `replace` · L57 `trim` · L83 `clean.length` · L52 `string` · L54 `boolean` · L79 `jsonMsgMatch` · topics: format fail message key serialize
- `packages/core/src/llm-client.ts:86` · `parseOptionalHttpUrl` · L87 `trim` · L93 `Error` · L95 `parsed.protocol` · L86 `string` · L91 `URL`
- `packages/core/src/llm-client.ts:108` · `resolveProviderSettings` · L119 `parseOptionalHttpUrl` · L119 `config.baseUrl` · L133 `process.env` · L119 `configUrl` · L117 `rawModel.replace` · L112 `config.provider` · L115 `trim` · L115 `config.model`
- `packages/core/src/llm-client.ts:147` · `readBoundedText` · L162 `value.byteLength` · L164 `slice.byteLength` · L178 `c.byteLength` · L180 `combined.byteLength` · L147 `maxBytes` · L159 `reader.cancel` · L162 `value.subarray` · L163 `chunks.push`
- `packages/core/src/llm-client.ts:183` · `parseJsonResponse` · L184 `readBoundedText` · L188 `res.headers` · L188 `get` · L189 `Error` · L183 `async` · L183 `string` · L186 `JSON.parse` · L183 `providerLabel`
- `packages/core/src/llm-client.ts:193` · `joinNonEmptyTexts` · L196 `t.trim` · L194 `parts.length` · L196 `filter` · L198 `trim` · L199 `joined.length` · L193 `string` · L196 `length` · L197 `join`
- `packages/core/src/llm-client.ts:202` · `buildOpenAiEndpoints` · L205 `responsesUrl` · L202 `baseUrl` · L203 `isExplicitResponses` · L203 `boolean` · L204 `chatUrl` · L204 `string`
- `packages/core/src/llm-client.ts:233` · `buildAnthropicEndpoint` · L234 `baseUrl.toString` · L235 `base.pathname` · L243 `base.toString` · L234 `URL` · L235 `replace` · L233 `baseUrl` · L233 `string` · L235 `cleanPath`
- `packages/core/src/llm-client.ts:246` · `buildGeminiEndpoint` · L247 `baseUrl.toString` · L248 `base.pathname` · L249 `model.replace` · L250 `cleanPath.includes` · L257 `base.toString` · L247 `URL` · L248 `replace` · L249 `encodeURIComponent`
- `packages/core/src/llm-client.ts:260` · `isReasoningStyleModel` · L261 `targetModel.split` · L261 `trim` · L260 `string` · L260 `boolean` · L262 `i.test` · L261 `pop` · L262 `b` · L260 `targetModel`
- `packages/core/src/llm-client.ts:265` · `testLLMConnection` · L325 `formatFriendlyLlmError` · L269 `Date.now` · L272 `resolveProviderSettings` · L276 `config.provider` · L277 `config.model` · L279 `err.message` · L279 `String` · L283 `resolved.provider`
- `packages/core/src/llm-client.ts:330` · `callLLM` · L394 `respData.output_text` · L356 `readBoundedText` · L360 `joinNonEmptyTexts` · L390 `output_text` · L359 `parseJsonResponse` · L368 `responsesUrl` · L345 `AbortSignal.timeout` · L336 `resolveProviderSettings`
- `packages/core/src/llm-client.ts:371` · `callResponses` · L394 `respData.output_text` · L386 `readBoundedText` · L390 `output_text` · L394 `joinNonEmptyTexts` · L378 `AbortSignal.timeout` · L371 `async` · L372 `fetch` · L387 `Error`
- `packages/core/src/llm-client.ts:516` · `detectLocalEnvironmentProviders` · L516 `async` · L517 `boolean` · L517 `probeOllama` · topics: process environment variable timeout key value
- `packages/core/src/llm.ts:44` · `asNonEmptyString` · L46 `val.trim` · L47 `t.length` · L44 `val` · L44 `string`
- `packages/core/src/llm.ts:52` · `normalizeStringArray` · L55 `item.trim` · L61 `s.trim` · L56 `filter` · L60 `split` · L52 `val` · L55 `item` · L53 `Array.isArray` · L55 `map`
- `packages/core/src/llm.ts:67` · `sanitizeContradictions` · L73 `asNonEmptyString` · L68 `Array.isArray` · L67 `val` · L67 `string` · L70 `item` · L78 `out.push` · L73 `obj.existingClaim` · L74 `obj.newClaim`
- `packages/core/src/llm.ts:90` · `sanitizeCitations` · L96 `asNonEmptyString` · L91 `Array.isArray` · L99 `String` · L99 `out.length` · L90 `val` · L93 `item` · L95 `string` · L98 `out.push`
- `packages/core/src/llm.ts:108` · `disambiguateSlug` · L115 `used.add` · L108 `string` · L110 `used.has`
- `packages/core/src/llm.ts:119` · `compileSourceToCandidates` · L129 `Math.max` · L129 `Math.min` · L161 `filter` · L161 `item.overlap` · L161 `existingPages.length` · L162 `sort` · L163 `slice` · L186 `source.text`
- `packages/core/src/llm.ts:128` · `emitMonotonic` · L129 `Math.max` · L129 `Math.min` · L128 `CompileEvent` · L129 `lastProgress` · L131 `onEvent` · L129 `ev.progress`
- `packages/core/src/llm.ts:300` · `compileCodebaseDeep` · L317 `analysis.rootPath` · L316 `existingPages.find` · L319 `usedSlugs.add` · L324 `moduleSlugMap.set` · L310 `Date` · L310 `toISOString` · L320 `slice` · L324 `m.key` · topics: read path check commit
- `packages/core/src/llm.ts:681` · `compileSingleModuleDeep` · L728 `scanText.matchAll` · L717 `sanitizeErrorMessage` · L737 `removed.length` · L692 `existingPages.find` · L714 `reply.trim` · L728 `Array.from` · L735 `currentSet.has` · L699 `resolveProviderSettings`
- `packages/core/src/markdown.ts:6` · `normalizeSlugRaw` · L18 `Buffer.byteLength` · L10 `toLowerCase` · L20 `createHash` · L27 `truncated.replace` · L9 `trim` · L11 `replace` · L20 `update` · L20 `slice`
- `packages/core/src/markdown.ts:31` · `slugify` · L32 `normalizeSlugRaw` · L31 `input` · L31 `string`
- `packages/core/src/markdown.ts:35` · `stripFencedCodeBlocks` · L42 `line.trimStart` · L36 `markdown.split` · L43 `trimmed.match` · L50 `trimmed.slice` · L48 `marker.length` · L35 `string` · L38 `fenceChar` · L39 `fenceLen`
- `packages/core/src/markdown.ts:61` · `stripInlineCode` · L62 `markdown.replace` · L61 `string`
- `packages/core/src/markdown.ts:65` · `extractWikiLinks` · L66 `stripInlineCode` · L66 `stripFencedCodeBlocks` · L73 `links.add` · L75 `Array.from` · L72 `normalizeSlugRaw` · L65 `string` · L70 `match` · L70 `RegExpExecArray`
- `packages/core/src/markdown.ts:78` · `extractCitations` · L85 `rawLine.trim` · L96 `line.match` · L80 `stripFencedCodeBlocks` · L81 `cleaned.split` · L100 `p.trim` · L99 `trim` · L100 `split` · L104 `parts.length`
- `packages/core/src/markdown.ts:124` · `parseFrontmatter` · L128 `normalizedRaw.match` · L146 `rawLine.trim` · L167 `rawLine.indexOf` · L170 `rawLine.slice` · L176 `val.startsWith` · L176 `val.endsWith` · L177 `val.slice` · L128 `emptyMatch`
- `packages/core/src/markdown.ts:198` · `parseFlowArray` · L234 `buf.trim` · L235 `items.push` · L204 `inner.length` · L198 `string` · L201 `quote` · L234 `val` · L242 `last` · L234 `unescapeYamlScalar`
- `packages/core/src/markdown.ts:247` · `unescapeYamlScalar` · L248 `s.startsWith` · L248 `s.endsWith` · L250 `JSON.parse` · L253 `s.slice` · L248 `s.length` · L257 `replace` · L247 `string`
- `packages/core/src/markdown.ts:262` · `yamlEscape` · L262 `string`
- `packages/core/src/memory-compiler.ts:87` · `estimateTokens` · L92 `text.charCodeAt` · L91 `text.length` · L104 `Math.max` · L104 `Math.ceil` · L87 `text` · L87 `string` · L87 `number` · L89 `cjkChars` · topics: token blend text average char
- `packages/core/src/memory-compiler.ts:107` · `getTelemetryPath` · L107 `vaultRoot` · L107 `string` · L108 `path.join`
- `packages/core/src/memory-compiler.ts:111` · `appendTelemetryEvent` · L131 `path.dirname` · L137 `fs.readFileSync` · L139 `fs.writeFileSync` · L139 `lines.slice` · L124 `event.tokensSaved` · L130 `getTelemetryPath` · L138 `lines.length` · L113 `tokensSaved`
- `packages/core/src/memory-compiler.ts:148` · `readTelemetryEvents` · L166 `parsed.tokensSaved` · L153 `lines.slice` · L149 `getTelemetryPath` · L163 `parsed.query` · L164 `parsed.returnedTokens` · L165 `parsed.baselineTokens` · L149 `filePath` · L166 `tokensSaved`
- `packages/core/src/memory-compiler.ts:180` · `isGotchaOrAdr` · L181 `toLowerCase` · L180 `boolean` · L182 `test` · L180 `WikiPage`
- `packages/core/src/memory-compiler.ts:185` · `isArchitecturePage` · L186 `toLowerCase` · L185 `boolean` · L187 `test` · L185 `WikiPage`
- `packages/core/src/memory-compiler.ts:194` · `estimateVaultRawTokens` · L195 `number` · L194 `KolvVault` · L194 `WikiPage` · L195 `compiledWikiTokens` · L196 `estimatedRawTokens` · topics: sum token metric file
- `packages/core/src/memory-compiler.ts:240` · `detectLinkedGitRepos` · L245 `path.dirname` · L245 `vault.rootDir` · L241 `vault.listPages` · L246 `path.join` · L247 `candidates.add` · L252 `path.isAbsolute` · L265 `Array.from` · L265 `slice` · topics: search unique directory
- `packages/core/src/memory-compiler.ts:268` · `computeMemoryHealth` · L277 `readTelemetryEvents` · L277 `vault.rootDir` · L287 `ev.tokensSaved` · L281 `cumulativeTokensSaved` · L273 `vault.listPages` · L274 `vault.listProposals` · L289 `hitCounter.get` · L290 `hitCounter.set`
- `packages/core/src/memory-compiler.ts:355` · `trimMarkdownToBudget` · L364 `line.trimStart` · L366 `lineTokens` · L363 `markdown.split` · L365 `line.trim` · L356 `estimateTokens` · L364 `match` · L355 `string` · L355 `tokenBudget`
- `packages/core/src/memory-compiler.ts:392` · `buildContextPack` · L393 `renderPack` · L392 `ContextPackOptions` · L392 `KolvVault` · L392 `ContextPackResult`
- `packages/core/src/memory-compiler.ts:398` · `buildContextPackAsync` · L404 `options.maxTokens` · L402 `options.task` · L404 `Math.round` · L407 `vault.listPages` · L402 `trim` · L403 `parseSourceIntent` · L403 `options.intent` · L404 `options.mode`
- `packages/core/src/memory-compiler.ts:419` · `renderPack` · L434 `options.maxTokens` · L421 `options.task` · L424 `options.format` · L436 `RangeError` · L440 `maxTokens` · L426 `vault.listPages` · L427 `vault.listProposals` · L433 `allPages.filter`
- `packages/core/src/memory-compiler.ts:464` · `finish` · L470 `line.matchAll` · L488 `appendTelemetryEvent` · L488 `vault.rootDir` · L486 `tokensSaved` · L493 `maxTokens` · L470 `Array.from` · L474 `vault.getPage` · L485 `Math.max`
- `packages/core/src/memory-compiler.ts:509` · `append` · L511 `maxTokens` · L511 `estimateTokens` · L509 `line` · L509 `string`
- `packages/core/src/memory-compiler.ts:579` · `isOverview` · L580 `cited.has` · L579 `page.tags` · L579 `includes` · L580 `state.blocked` · L580 `has` · L580 `page.slug` · L579 `WikiPage`
- `packages/core/src/memory-compiler.ts:740` · `syncHarnessRules` · L761 `Buffer.byteLength` · L745 `path.resolve` · L755 `fs.writeFileSync` · L782 `fs.readFileSync` · L796 `block.trimEnd` · L797 `existing.trimEnd` · L788 `legacyEnd.length` · L796 `endMarker.length` · topics: write
- `packages/core/src/memory-distiller.ts:116` · `redactSecrets` · L121 `SERVER_CRED_CONTEXT_RE.test` · L119 `out.replace` · L116 `input` · L116 `string` · topics: redact key token server login text write
- `packages/core/src/memory-distiller.ts:127` · `decodeHtmlEntities` · L129 `replace` · L127 `input` · L127 `string`
- `packages/core/src/memory-distiller.ts:137` · `smartTruncate` · L143 `slice.lastIndexOf` · L139 `text.slice` · L138 `text.length` · L137 `maxLen` · L141 `Math.floor` · L142 `Math.max` · L151 `slice.slice` · L151 `trim`
- `packages/core/src/memory-distiller.ts:160` · `cleanSessionSnippet` · L163 `text.replace` · L160 `maxLen` · L164 `inner.replace` · L161 `decodeHtmlEntities` · L164 `trim` · L166 `compact.length` · L160 `string` · L160 `number`
- `packages/core/src/memory-distiller.ts:287` · `extractDataDrivenTopics` · L294 `toLowerCase` · L304 `token.length` · L295 `COMMIT_STOPWORDS.has` · L291 `subject.match` · L294 `part.trim` · L296 `scopes.add` · L301 `subject.replace` · L302 `stripped.matchAll`
- `packages/core/src/memory-distiller.ts:315` · `clusterCommitsDataDriven` · L373 `areaCounts.set` · L373 `areaCounts.get` · L365 `shaSet.size` · L317 `commits.filter` · L327 `seen.add` · L328 `topicHits.get` · L331 `topicHits.set` · L343 `Array.from` · topics: commit database
- `packages/core/src/memory-distiller.ts:396` · `classifyCommit` · L405 `toLowerCase` · L397 `subject.trim` · L396 `string` · L396 `ParsedCommit` · L400 `i.test` · L401 `b` · L406 `test`
- `packages/core/src/memory-distiller.ts:421` · `deriveAreaFromFiles` · L426 `counts.set` · L426 `counts.get` · L428 `Array.from` · L428 `counts.entries` · L422 `files.length` · L425 `deriveAdaptiveModuleKey` · L428 `sort` · L421 `string`
- `packages/core/src/memory-distiller.ts:438` · `mineGitHotspots` · L452 `options.pathPrefix` · L445 `path.resolve` · L505 `chunk.split` · L445 `resolveEffectiveRepoRoot` · L479 `process.env` · L439 `repoDirInput` · L441 `maxCommits` · L442 `pathPrefix` · topics: merge commit path prefix file root
- `packages/core/src/memory-distiller.ts:647` · `distillGitHistory` · L696 `sortedLessons.slice` · L670 `commits.length` · L699 `list.length` · L649 `repoDirInput` · L651 `maxCommits` · L692 `ParsedCommit` · L656 `Math.max` · L656 `Math.min` · topics: default commit
- `packages/core/src/memory-distiller.ts:692` · `rank` · L692 `ParsedCommit`
- `packages/core/src/memory-distiller.ts:705` · `kindLabel` · L705 `ParsedCommit` · L706 `isZh`
- `packages/core/src/memory-distiller.ts:985` · `decodeClaudeProjectName` · L986 `dirName.replace` · L987 `cleaned.split` · L989 `parts.slice` · L987 `filter` · L988 `parts.length` · L985 `dirName` · L985 `string` · L989 `join`
- `packages/core/src/memory-distiller.ts:992` · `walkJsonlFiles` · L996 `fs.readdirSync` · L992 `rootDir` · L1002 `path.join` · L1003 `entry.isDirectory` · L1002 `entry.name` · L1005 `endsWith` · L992 `string` · L992 `maxDepth`
- `packages/core/src/memory-distiller.ts:1012` · `extractSessionPreview` · L1033 `extractUserTextFromRecord` · L1035 `text.replace` · L1034 `text.length` · L1012 `filePath` · L1017 `bytesRead` · L1014 `fs.openSync` · L1016 `Buffer.alloc` · L1017 `fs.readSync`
- `packages/core/src/memory-distiller.ts:1056` · `extractTurnFromRecord` · L1079 `text.startsWith` · L1066 `Array.isArray` · L1061 `obj.message` · L1065 `trim` · L1068 `filter` · L1070 `Boolean` · L1072 `b.text` · L1100 `Set`
- `packages/core/src/memory-distiller.ts:1133` · `extractUserTextFromRecord` · L1133 `string` · L1134 `extractTurnFromRecord` · L1135 `turn.text`
- `packages/core/src/memory-distiller.ts:1141` · `discoverAgentSessions` · L1147 `path.dirname` · L1176 `item.filePath` · L1151 `baseName.startsWith` · L1160 `decodeClaudeProjectName` · L1143 `filePath` · L1184 `sizeBytes` · L1145 `path.join` · L1147 `path.basename` · topics: session file first
- `packages/core/src/memory-distiller.ts:1216` · `distillAgentSessions` · L1255 `path.dirname` · L1224 `path.resolve` · L1231 `resolved.endsWith` · L1232 `resolved.startsWith` · L1262 `fs.readFileSync` · L1236 `validPaths.length` · L1255 `decodeClaudeProjectName` · L1224 `path.join` · topics: pair user root session
- `packages/core/src/project-history.ts:16` · `localGit` · L22 `process.env` · L33 `maxBuffer` · L36 `result.status` · L36 `result.error` · L36 `Error` · L16 `root` · L16 `string` · L16 `input`
- `packages/core/src/project-history.ts:42` · `readChanges` · L43 `Number.isInteger` · L43 `RangeError` · L69 `files.length` · L45 `path.join` · L65 `log.split` · L66 `block.split` · L68 `paths.map` · L68 `p.replace` · topics: read first sequence title path index request
- `packages/core/src/project-history.ts:80` · `features` · L91 `token.slice` · L85 `toLowerCase` · L90 `token.length` · L86 `clean.matchAll` · L88 `bag.add` · L83 `slice` · L84 `replace` · L80 `text`
- `packages/core/src/project-history.ts:97` · `digest` · L98 `createHmac` · L98 `update` · L98 `slice` · L97 `string` · L97 `value`
- `packages/core/src/project-history.ts:101` · `makeHistory` · L104 `randomBytes` · L109 `files.length` · L111 `items.push` · L104 `toString` · L108 `change.files` · L108 `filter` · L111 `terms.length` · L103 `string`
- `packages/core/src/project-history.ts:118` · `rankHistory` · L121 `query.size` · L128 `items.length` · L136 `files.length` · L124 `frequency.set` · L124 `frequency.get` · L127 `terms.filter` · L127 `query.has` · L136 `votes.set` · topics: file previous name
- `packages/core/src/project-history.ts:146` · `cachePath` · L147 `process.env` · L149 `createHash` · L150 `vault.rootDir` · L148 `Error` · L150 `update` · L146 `root` · L146 `string` · L147 `dir`
- `packages/core/src/project-history.ts:155` · `accepted` · L156 `vault.getCompiledSourceRoots` · L164 `files.add` · L160 `roots.length` · L157 `pages.filter` · L159 `sources.filter` · L162 `body.split` · L156 `Set` · L158 `selected.length`
- `packages/core/src/project-history.ts:168` · `learnProjectHistory` · L176 `path.dirname` · L171 `path.resolve` · L179 `fs.writeFileSync` · L175 `cachePath` · L184 `item.files` · L170 `vault.listPages` · L171 `snapshot.root` · L171 `snapshot.files`
- `packages/core/src/project-history.ts:187` · `forgetProjectHistory` · L188 `path.resolve` · L188 `cachePath` · L187 `string` · L188 `fs.rmSync` · L187 `KolvVault`
- `packages/core/src/project-history.ts:191` · `coChangeFiles` · L197 `weights.set` · L197 `weights.get` · L194 `history.items` · L197 `files.length` · L201 `filter` · L201 `row.weight` · L202 `sort` · L203 `slice`
- `packages/core/src/project-history.ts:207` · `historyHints` · L214 `fs.readFileSync` · L224 `path.resolve` · L211 `cachePath` · L213 `stat.isFile` · L214 `JSON.parse` · L218 `Array.isArray` · L223 `ranked.filter` · L211 `snapshot.root`
- `packages/core/src/project-history.ts:239` · `traceSourceCalls` · L240 `Number.isInteger` · L240 `RangeError` · L242 `vault.listPages` · L248 `location.split` · L244 `filter` · L246 `found.length` · L246 `Error` · L239 `string`
- `packages/core/src/project-history.ts:251` · `relatedProjectFiles` · L253 `vault.listPages` · L251 `task` · L251 `string` · L252 `vault.refreshIfStale` · L253 `historyHints` · L251 `KolvVault`
- `packages/core/src/prose.ts:12` · `current` · L12 `string` · L12 `value`
- `packages/core/src/prose.ts:16` · `documentedDefault` · L17 `row.split` · L24 `replace` · L26 `trim` · L16 `row` · L16 `string` · L17 `first` · L36 `value` · L18 `uncertain.test` · topics: word end
- `packages/core/src/prose.ts:45` · `runtimeMinimum` · L91 `version.split` · L92 `floors.sort` · L90 `floors.length` · L83 `rest.matchAll` · L86 `rest.slice` · L88 `floors.push` · L48 `replace` · L86 `m.index`
- `packages/core/src/prose.ts:91` · `rank` · L91 `version.split` · L91 `version` · L91 `string` · L91 `map` · L91 `concat`
- `packages/core/src/prose.ts:102` · `deployment` · L102 `row` · L102 `string` · L103 `i.test` · L106 `i.exec` · L111 `u.exec` · L109 `current`
- `packages/core/src/prose.ts:122` · `explicitProse` · L181 `row.replace` · L123 `documentedDefault` · L125 `replace` · L126 `trim` · L128 `split` · L130 `find` · L122 `line` · L122 `string`
- `packages/core/src/qa.ts:30` · `extractQueryMatchTerms` · L32 `tokenizeMixed` · L34 `terms.add` · L37 `tok.slice` · L47 `Array.from` · L36 `tok.length` · L30 `string` · L33 `QA_STOPWORDS.has` · L44 `word`
- `packages/core/src/qa.ts:54` · `buildGroundedPageContext` · L63 `sec.toLowerCase` · L54 `maxChars` · L59 `compacted.split` · L66 `lower.includes` · L71 `scored.sort` · L81 `chosen.sort` · L56 `replace` · L57 `compacted.length` · topics: query start
- `packages/core/src/qa.ts:85` · `collectDeduplicatedCitations` · L88 `answerText.includes` · L104 `seen.add` · L87 `sort` · L99 `slice` · L100 `p.title` · L105 `String` · L105 `out.length` · L85 `answerText`
- `packages/core/src/qa.ts:115` · `answerQuestionFromPages` · L124 `question.trim` · L128 `vaultPages.slice` · L143 `reply.trim` · L129 `resolveProviderSettings` · L130 `resolved.provider` · L141 `trim` · L147 `p.title` · L148 `p.category`
- `packages/core/src/qa.ts:412` · `cleanSnippet` · L414 `replace` · L416 `trim` · L412 `string`
- `packages/core/src/semantic-source.ts:22` · `hash` · L22 `createHash` · L22 `update` · L22 `text` · L22 `string` · L22 `digest`
- `packages/core/src/semantic-source.ts:23` · `home` · L26 `path.resolve` · L24 `process.env` · L24 `path.join` · L25 `path.isAbsolute` · L25 `Error` · L24 `dir` · L24 `os.homedir`
- `packages/core/src/semantic-source.ts:28` · `indexPath` · L28 `vault.rootDir` · L28 `hash` · L28 `path.join` · L28 `home` · L28 `KolvVault`
- `packages/core/src/semantic-source.ts:39` · `snapshot` · L41 `createHash` · L49 `rows.length` · L45 `digest.update` · L48 `path.isAbsolute` · L50 `rows.push` · L41 `update` · L43 `filter` · L44 `sort`
- `packages/core/src/semantic-source.ts:56` · `describe` · L61 `toLowerCase` · L61 `path.extname` · L58 `replace` · L60 `trim` · L61 `entry.line` · L61 `entry.file` · L62 `slice` · L56 `string`
- `packages/core/src/semantic-source.ts:65` · `describeSources` · L66 `vault.getCompiledSourceRoots` · L71 `groups.set` · L72 `groups.get` · L74 `groups.values` · L79 `row.split` · L67 `rows.length` · L78 `loadDeclarationFile` · L69 `rows.forEach`
- `packages/core/src/semantic-source.ts:92` · `startEncoder` · L94 `fileURLToPath` · L98 `process.env` · L131 `texts.length` · L133 `setTimeout` · L139 `buffer.length` · L146 `buffer.byteOffset` · L93 `path.join` · L131 `Buffer.alloc` · topics: install user directory
- `packages/core/src/semantic-source.ts:108` · `stop` · L109 `clearTimeout` · L112 `Error` · L112 `failed` · L111 `child.kill`
- `packages/core/src/semantic-source.ts:118` · `keepAlive` · L118 `boolean` · L121 `stream` · L119 `child.ref` · L120 `child.unref` · L121 `child.stdin` · L121 `child.stdout` · L123 `pipe.ref` · L124 `pipe.unref`
- `packages/core/src/semantic-source.ts:127` · `run` · L131 `texts.length` · L133 `setTimeout` · L139 `buffer.length` · L146 `buffer.byteOffset` · L131 `Buffer.alloc` · L140 `part.copy` · L145 `buffer.swap32` · L130 `clearTimeout`
- `packages/core/src/semantic-source.ts:138` · `receive` · L139 `buffer.length` · L146 `buffer.byteOffset` · L149 `setTimeout` · L140 `part.copy` · L145 `buffer.swap32` · L139 `part.length` · L144 `clearTimeout` · L146 `Float32Array`
- `packages/core/src/semantic-source.ts:161` · `encodeLocal` · L162 `texts.length` · L162 `Promise.resolve` · L164 `queue.then` · L162 `Float32Array` · L165 `worker.dir` · L166 `startEncoder` · L161 `string` · L161 `query`
- `packages/core/src/semantic-source.ts:179` · `warmSourceEncoder` · L186 `queue.then` · L191 `encodeLocal` · L192 `options.rerank` · L179 `async` · L179 `boolean` · L182 `close` · L194 `error` · L187 `stop`
- `packages/core/src/semantic-source.ts:182` · `close` · L186 `queue.then` · L187 `stop`
- `packages/core/src/semantic-source.ts:206` · `readIndex` · L214 `bytes.toString` · L218 `Number.isInteger` · L220 `checksum.equals` · L211 `bytes.length` · L219 `createHash` · L222 `keys.length` · L209 `stat.isFile` · L210 `fs.readFileSync` · topics: search key row
- `packages/core/src/semantic-source.ts:233` · `indexSourceSemantics` · L260 `keys.filter` · L238 `rows.length` · L267 `previous.keys` · L267 `keys.length` · L235 `vault.listPages` · L247 `keys.map` · L250 `keys.forEach` · L252 `missing.set`
- `packages/core/src/semantic-source.ts:305` · `parseSourceIntent` · L314 `Array.isArray` · L310 `item.description` · L311 `trim` · L313 `item.symbols` · L318 `TypeError` · L305 `input` · L307 `item` · L312 `length`
- `packages/core/src/semantic-source.ts:323` · `cosine` · L323 `row` · L323 `number` · L323 `query`
- `packages/core/src/semantic-source.ts:332` · `candidatesFor` · L340 `line.split` · L343 `s.toLowerCase` · L349 `proposed.findIndex` · L351 `lexicalRows.indexOf` · L364 `file.localeCompare` · L347 `toLowerCase` · L364 `file.length` · L348 `full.split` · topics: set evidence name index
- `packages/core/src/semantic-source.ts:370` · `asHint` · L371 `r.page`
- `packages/core/src/semantic-source.ts:374` · `rankSources` · L388 `filter` · L389 `slice` · L379 `best.rank` · L380 `best.score` · L381 `best.lex` · L381 `best.overlap` · L381 `best.sim` · L388 `h.rank`
- `packages/core/src/semantic-source.ts:393` · `rerankSources` · L400 `query.slice` · L395 `ranked.filter` · L395 `ranked.slice` · L405 `hits.slice` · L395 `Set` · L395 `slice` · L400 `encodeLocal` · L401 `sort`
- `packages/core/src/semantic-source.ts:408` · `semanticLocations` · L423 `task.match` · L431 `task.slice` · L416 `indexPath` · L425 `rows.length` · L427 `readIndex` · L415 `pages.filter` · L422 `body.split` · L433 `rows.map`
- `packages/core/src/source-calls.ts:43` · `bindings` · L50 `list.split` · L61 `list.startsWith` · L64 `list.replace` · L78 `line.slice` · L72 `line.length` · L47 `result.set` · L51 `part.trim` · L62 `Math.min` · topics: resolve name file
- `packages/core/src/source-calls.ts:45` · `add` · L47 `result.set` · L46 `module.length` · L45 `string` · L45 `name` · L46 `identifier.test` · L47 `result.has` · L46 `test`
- `packages/core/src/source-calls.ts:49` · `named` · L50 `list.split` · L51 `part.trim` · L51 `split` · L52 `add` · L49 `list` · L49 `string` · L52 `identifier.test` · L51 `name`
- `packages/core/src/source-calls.ts:100` · `functionBody` · L110 `line.trim` · L110 `line.search` · L135 `line.slice` · L102 `lines.length` · L135 `end.index` · L102 `Math.min` · L145 `rest.slice` · L150 `rest.trim`
- `packages/core/src/source-calls.ts:160` · `extractFileFacts` · L172 `line.search` · L184 `facts.defaultName` · L213 `bodyLines.length` · L165 `clean.split` · L171 `lines.entries` · L182 `source.split` · L188 `clean.matchAll` · L196 `s.trim`
- `packages/core/src/source-calls.ts:229` · `parseDeclaration` · L231 `path.isAbsolute` · L232 `Number` · L229 `row` · L229 `string` · L232 `file` · L232 `line` · L230 `exec` · L231 `isLocationSource`
- `packages/core/src/source-calls.ts:235` · `targets` · L237 `file.endsWith` · L236 `dirname` · L239 `module.slice` · L245 `base.slice` · L236 `path.posix` · L239 `replace` · L235 `file` · L235 `string`
- `packages/core/src/source-calls.ts:253` · `selectRows` · L255 `groups.reduce` · L255 `groups.flat` · L254 `filter` · L254 `r.length` · L255 `rows.length` · L257 `selected.length` · L253 `FileFacts` · L253 `limit` · topics: file round preserve order
- `packages/core/src/source-calls.ts:268` · `callTarget` · L278 `file.endsWith` · L279 `name.split` · L288 `paths.length` · L290 `dest.defaultName` · L278 `name.includes` · L283 `paths.some` · L275 `call.name` · L276 `filter` · topics: resolve path check index open
- `packages/core/src/source-calls.ts:295` · `linkCalls` · L301 `indexed.add` · L302 `files.get` · L304 `declarations.set` · L310 `indexed.has` · L314 `files.has` · L318 `declarations.get` · L299 `parseDeclaration` · L302 `d.file`
- `packages/core/src/source-calls.ts:326` · `tracePageCalls` · L330 `row.startsWith` · L332 `symbols.set` · L340 `symbols.get` · L357 `seen.add` · L361 `edges.filter` · L364 `Math.max` · L368 `children.add` · L372 `parents.add`
- `packages/core/src/source-calls.ts:354` · `add` · L356 `selected.length` · L355 `key` · L356 `limit` · L356 `seen.has` · L357 `seen.add` · L358 `selected.push` · L355 `edge.caller` · L355 `edge.callee`
- `packages/core/src/source-excerpt.ts:9` · `readIndexedSource` · L18 `vault.getCompiledSourceRoots` · L22 `row.split` · L27 `row.startsWith` · L11 `path.isAbsolute` · L19 `vault.listPages` · L20 `s.startsWith` · L27 `rows.some` · L11 `split` · topics: read path query root
- `packages/core/src/source-excerpt.ts:33` · `loadDeclarationFile` · L51 `stripCommentsPreserveLines` · L49 `toLowerCase` · L34 `path.isAbsolute` · L35 `path.join` · L39 `fs.openSync` · L44 `Buffer.alloc` · L44 `Math.min` · L45 `buffer.subarray`
- `packages/core/src/source-excerpt.ts:55` · `previewLines` · L57 `text.replace` · L58 `block.replace` · L59 `safe.split` · L59 `slice` · L61 `replace` · L55 `text` · L55 `string` · L55 `number`
- `packages/core/src/source-locations.ts:10` · `isLocationSource` · L12 `isNonProductionFile` · L10 `file` · L10 `string` · L10 `boolean` · L11 `u.test` · L11 `i.test`
- `packages/core/src/source-locations.ts:15` · `declaration` · L19 `text.replace` · L15 `text` · L15 `string` · L15 `inClass` · L15 `boolean` · L20 `name` · L16 `exec`
- `packages/core/src/source-locations.ts:26` · `references` · L32 `line.trimStart` · L34 `text.startsWith` · L35 `text.slice` · L30 `lines.length` · L34 `line.length` · L34 `text.length` · L37 `name.length` · L28 `symbol.split`
- `packages/core/src/source-locations.ts:51` · `documentationSummary` · L66 `line.trim` · L67 `line.split` · L73 `line.startsWith` · L75 `lines.slice` · L55 `lines.length` · L55 `Math.min` · L68 `line.includes` · L71 `Math.max` · topics: name index
- `packages/core/src/source-locations.ts:94` · `collectSourceLocations` · L107 `line.trimStart` · L103 `rows.length` · L105 `lines.length` · L109 `line.length` · L109 `text.length` · L123 `name.length` · L113 `className` · L95 `clean.split`
- `packages/core/src/source-locations.ts:145` · `sourcePriority` · L146 `Number` · L145 `file` · L145 `string` · L145 `number` · L146 `i.test`
- `packages/core/src/source-locations.ts:161` · `isOverviewTask` · L161 `string` · L161 `boolean` · L162 `i.test` · L161 `task`
- `packages/core/src/source-locations.ts:165` · `matchSourceLocations` · L167 `task.slice` · L178 `row.startsWith` · L179 `row.split` · L187 `file.replace` · L168 `query.size` · L169 `toLowerCase` · L178 `row.length` · L170 `text.match`
- `packages/core/src/source-locations.ts:253` · `related` · L253 `ref.name` · L253 `best.name` · L253 `LocationMatch` · L253 `hit.page` · L253 `best.page` · L253 `hit.references` · L253 `some`
- `packages/core/src/source-terms.ts:94` · `normalize` · L97 `word.endsWith` · L97 `word.slice` · L98 `word.replace` · L98 `word.length` · L95 `aliases.get` · L96 `stopWords.has` · L99 `stem.replace` · L94 `word`
- `packages/core/src/source-terms.ts:103` · `terms` · L107 `parts.toLowerCase` · L113 `word.slice` · L111 `word.length` · L104 `identifier.replace` · L109 `result.add` · L113 `aliases.get` · L104 `replace` · L107 `match`
- `packages/core/src/source-terms.ts:125` · `queryTerms` · L126 `task.replace` · L127 `words.filter` · L128 `task.match` · L127 `stopWords.has` · L129 `query.add` · L129 `aliases.get` · L127 `Set` · L127 `slice`
- `packages/core/src/subsystem-deep.ts:75` · `readHeadUtf8` · L75 `maxBytes` · L76 `fs.openSync` · L79 `stat.isFile` · L80 `Math.min` · L81 `Buffer.allocUnsafe` · L85 `fs.closeSync` · L80 `stat.size` · L83 `toString`
- `packages/core/src/subsystem-deep.ts:89` · `walkSubsystemFiles` · L105 `fs.readdirSync` · L122 `path.relative` · L100 `queue.length` · L119 `toLowerCase` · L90 `rootDir` · L114 `IGNORED_DIRS.has` · L120 `CODE_EXTS.has` · L101 `queue.shift`
- `packages/core/src/subsystem-deep.ts:138` · `inspectSubsystemDeep` · L146 `path.resolve` · L147 `subsystemRelPath.trim` · L180 `churnByFile.set` · L146 `resolveEffectiveRepoRoot` · L192 `toLowerCase` · L139 `repoDirInput` · L142 `maxCommits` · L143 `maxFiles` · topics: read config line number fail path
- `packages/core/src/subsystem-deep.ts:297` · `compileSubsystemDeepPage` · L338 `vault.getConfig` · L299 `repoDirInput` · L302 `maxCommits` · L310 `maxFiles` · L317 `vault.getPage` · L318 `Date` · L318 `toISOString` · L322 `Boolean` · topics: merge file line condition
- `packages/core/src/usage-study.ts:20` · `dir` · L20 `path.join` · L20 `root` · L20 `string`
- `packages/core/src/usage-study.ts:21` · `save` · L22 `fs.writeFileSync` · L21 `file` · L21 `string` · L21 `record` · L22 `JSON.stringify`
- `packages/core/src/usage-study.ts:23` · `read` · L23 `JSON.parse` · L23 `fs.readFileSync` · L23 `file` · L23 `string`
- `packages/core/src/usage-study.ts:24` · `config` · L30 `Number.isSafeInteger` · L25 `path.join` · L28 `Error` · L29 `read` · L33 `Number` · L33 `String` · L24 `folder` · L24 `string`
- `packages/core/src/usage-study.ts:38` · `recordLookup` · L49 `task.trim` · L56 `task.normalize` · L56 `toLowerCase` · L48 `Date.now` · L64 `path.join` · L46 `dir` · L47 `config` · L49 `state.start` · topics: search query title
- `packages/core/src/usage-study.ts:50` · `fingerprint` · L50 `createHmac` · L50 `state.key` · L50 `update` · L50 `value` · L50 `string` · L50 `digest`
- `packages/core/src/usage-study.ts:72` · `usageStudy` · L81 `Intl.DateTimeFormat` · L77 `fs.writeFileSync` · L104 `fs.readdirSync` · L110 `Number.isSafeInteger` · L123 `events.sort` · L132 `days.add` · L80 `randomBytes` · L81 `resolvedOptions`
- `packages/core/src/vault.ts:43` · `writeFileAtomic` · L44 `path.dirname` · L46 `path.join` · L43 `filePath` · L43 `string` · L44 `dir` · L46 `tmpPath` · L49 `encoding` · L45 `fs.mkdirSync`
- `packages/core/src/vault.ts:71` · `KolvVault.constructor` · L72 `path.resolve` · L72 `this.rootDir` · L77 `this.configPath` · L78 `this.dbPath` · L71 `rootDir` · L73 `path.join` · L73 `this.rawDir` · L74 `this.wikiDir`
- `packages/core/src/vault.ts:81` · `KolvVault.init` · L88 `this.getConfig` · L98 `fs.writeFileSync` · L87 `this.configPath` · L91 `this.rootDir` · L106 `config.autoGitCommit` · L91 `path.basename` · L101 `path.join` · L82 `this.rawDir`
- `packages/core/src/vault.ts:118` · `KolvVault.getConfig` · L122 `fs.readFileSync` · L122 `JSON.parse` · L119 `this.configPath` · L119 `fs.existsSync` · L120 `this.init` · L118 `KolvConfig`
- `packages/core/src/vault.ts:125` · `KolvVault.updateConfig` · L127 `writeFileAtomic` · L126 `this.getConfig` · L127 `this.configPath` · L127 `JSON.stringify` · L125 `KolvConfig`
- `packages/core/src/vault.ts:131` · `KolvVault.getDB` · L133 `this.metaDir` · L134 `this.dbPath` · L131 `KolvIndexDB` · L133 `fs.mkdirSync` · L132 `this.db`
- `packages/core/src/vault.ts:139` · `KolvVault.close` · L140 `this.db`
- `packages/core/src/vault.ts:144` · `KolvVault.reindex` · L148 `files.sort` · L153 `fs.readFileSync` · L154 `path.relative` · L152 `filePath` · L147 `this.collectMarkdownFiles` · L148 `a.localeCompare` · L155 `rel.replace` · L164 `usedSlugs.add`
- `packages/core/src/vault.ts:222` · `KolvVault.refreshIfStale` · L223 `this.indexed` · L222 `boolean` · L224 `this.reindex` · L227 `this.computeWikiFingerprint` · L228 `this.wikiFingerprint` · L227 `nextFp` · topics: compare sort path file timestamp size read write lock preserve
- `packages/core/src/vault.ts:235` · `KolvVault.computeWikiFingerprint` · L239 `files.sort` · L244 `path.relative` · L238 `this.collectMarkdownFiles` · L239 `a.localeCompare` · L236 `this.wikiDir` · L244 `st.size` · L235 `string` · L236 `fs.existsSync`
- `packages/core/src/vault.ts:252` · `KolvVault.ensureIndexed` · L254 `this.reindex` · L253 `this.indexed`
- `packages/core/src/vault.ts:258` · `KolvVault.listPages` · L259 `this.ensureIndexed` · L260 `this.pageCache` · L260 `values` · L260 `sort` · L260 `a.title` · L260 `localeCompare` · L260 `b.title` · L260 `Array.from`
- `packages/core/src/vault.ts:263` · `KolvVault.getPage` · L264 `this.ensureIndexed` · L265 `this.pageCache` · L263 `string` · L265 `get` · L265 `slugify` · L263 `WikiPage`
- `packages/core/src/vault.ts:268` · `KolvVault.savePage` · L280 `filePath.startsWith` · L283 `path.dirname` · L272 `path.resolve` · L276 `existingResolved.startsWith` · L284 `rawMarkdown.trimEnd` · L268 `commitMessage` · L272 `resolvedWikiDir` · L273 `filePath`
- `packages/core/src/vault.ts:304` · `KolvVault.knowledge` · L307 `this.getDB` · L306 `this.listPages` · L316 `path.isAbsolute` · L319 `missing.add` · L322 `this.listProposals` · L307 `Set` · L307 `listSourceOrigins` · L322 `codeRevisions`
- `packages/core/src/vault.ts:325` · `KolvVault.lessonCodeRevision` · L326 `this.getDB` · L326 `this.listPages` · L326 `Set` · L326 `listSourceOrigins` · L326 `codeRevisions`
- `packages/core/src/vault.ts:329` · `KolvVault.getNeighbors` · L330 `this.ensureIndexed` · L331 `this.getDB` · L332 `this.pageCache` · L332 `filter` · L332 `Boolean` · L329 `string` · L332 `slugs.map` · L331 `slugify`
- `packages/core/src/vault.ts:336` · `KolvVault.getGraph` · L380 `edgeSet.values` · L383 `edgeSet.size` · L337 `this.listPages` · L338 `this.listProposals` · L345 `pendingBySlug.set` · L346 `Array.isArray` · L356 `edgeSet.has` · L357 `edgeSet.set`
- `packages/core/src/vault.ts:556` · `KolvVault.resolveProposalPath` · L562 `resolved.startsWith` · L558 `Error` · L560 `this.proposalsDir` · L556 `string` · L560 `baseDir` · L560 `path.resolve` · L557 `test` · L562 `path.sep`
- `packages/core/src/vault.ts:711` · `KolvVault.listProposals` · L713 `fs.readdirSync` · L717 `fs.readFileSync` · L757 `items.sort` · L723 `parsed.status` · L724 `parsed.createdAt` · L733 `parsed.diffLines` · L741 `normalized.status` · L713 `f.endsWith`
- `packages/core/src/vault.ts:760` · `KolvVault.getProposal` · L763 `this.resolveProposalPath` · L768 `fs.readFileSync` · L768 `JSON.parse` · L760 `string` · L761 `file` · L767 `fs.existsSync` · L760 `ReviewProposal`
- `packages/core/src/vault.ts:830` · `KolvVault.rejectProposal` · L831 `this.resolveProposalPath` · L833 `fs.readFileSync` · L838 `writeFileAtomic` · L833 `JSON.parse` · L832 `Error` · L834 `proposal.status` · L830 `string` · L831 `file`
- `packages/core/src/vault.ts:842` · `KolvVault.ask` · L867 `lines.filter` · L873 `this.getDB` · L876 `this.getConfig` · L850 `lines.length` · L856 `this.listPages` · L858 `lines.join` · L867 `line.includes` · L846 `knowledgeLines`
- `packages/core/src/vault.ts:918` · `KolvVault.syncEmbeddings` · L919 `this.getDB` · L919 `this.getConfig` · L919 `this.listPages` · L918 `async` · L918 `LLMRuntimeOptions` · L919 `syncSemanticEmbeddings`
- `packages/core/src/vault.ts:922` · `KolvVault.getGitHistory` · L941 `line.split` · L923 `this.rootDir` · L934 `process.env` · L923 `path.join` · L924 `Math.max` · L924 `Math.min` · L924 `Math.floor` · L924 `Number`
- `packages/core/src/vault.ts:949` · `KolvVault.commitSnapshot` · L949 `message` · L949 `string` · L950 `this.tryGitCommit`
- `packages/core/src/vault.ts:953` · `KolvVault.tryGitCommit` · L954 `this.getConfig` · L956 `this.rootDir` · L957 `process.env` · L956 `path.join` · L955 `config.autoGitCommit` · L959 `execFileSync` · L953 `message` · L953 `string`
- `packages/core/src/vault.ts:994` · `KolvVault.getCompiledSourceRoots` · L1002 `path.dirname` · L1002 `dirs.add` · L995 `this.getDB` · L998 `origin.startsWith` · L1002 `st.isDirectory` · L1007 `Array.from` · L995 `listSourceOrigins` · L994 `string`
- `packages/core/src/vault.ts:1010` · `KolvVault.collectMarkdownFiles` · L1011 `fs.readdirSync` · L1013 `path.join` · L1014 `entry.isDirectory` · L1012 `entry.name` · L1012 `startsWith` · L1016 `endsWith` · L1010 `dir` · L1010 `string`
- `packages/mcp/src/index.ts:29` · `mcpError` · L30 `err.message` · L30 `String` · L32 `text` · L33 `isError`
- `packages/mcp/src/index.ts:37` · `createKolvMcpServer` · L99 `vault.getConfig` · L101 `appendTelemetryEvent` · L101 `vault.rootDir` · L89 `inputSchema` · L46 `vault.close` · L90 `z.string` · L91 `z.number` · L98 `vault.search`
- `packages/mcp/src/index.ts:42` · `closeVault` · L46 `vault.close` · L43 `vaultClosed`
- `packages/mcp/src/index.ts:400` · `resolveVaultRepoDir` · L407 `vault.getCompiledSourceRoots` · L401 `explicitRepoDir.trim` · L402 `path.resolve` · L409 `Error` · L400 `string` · L404 `vault.refreshIfStale` · L405 `detectLinkedGitRepos` · L400 `explicitRepoDir`
- `packages/mcp/src/index.ts:541` · `startKolvMcpStdio` · L550 `server.close` · L570 `server.connect` · L542 `createKolvMcpServer` · L556 `process.once` · L557 `process.exit` · L543 `StdioServerTransport` · L562 `process.stdin` · L541 `async`
- `packages/mcp/src/index.ts:546` · `shutdown` · L550 `server.close` · L546 `async` · L547 `shuttingDown`
- `packages/mcp/src/index.ts:577` · `parseMcpCliArgs` · L608 `path.resolve` · L608 `process.env` · L584 `process.cwd` · L588 `next.startsWith` · L595 `arg.startsWith` · L596 `arg.slice` · L581 `argv.length` · L589 `Error`
- `packages/mcp/src/index.ts:612` · `isExecutedDirectly` · L615 `fileURLToPath` · L616 `path.resolve` · L613 `process.argv` · L612 `boolean` · L615 `selfPath` · L615 `url` · L616 `entryPath` · L615 `fs.realpathSync`
- `packages/web/src/App.tsx:74` · `loadSavedRuntime` · L92 `DEFAULT_RUNTIME.baseUrl` · L77 `window.sessionStorage` · L77 `getItem` · L75 `sessionKey` · L84 `JSON.parse` · L85 `Array.isArray` · L88 `DEFAULT_RUNTIME.provider` · L89 `DEFAULT_RUNTIME.model`
- `packages/web/src/App.tsx:110` · `App` · L118 `setSearchQuery` · L112 `VaultListItem` · L115 `setBootError` · L116 `setActiveTab` · L118 `searchQuery` · L122 `setShowCmdK` · L125 `setLiveCompileStatus` · L127 `loadSavedRuntime`
- `packages/web/src/App.tsx:173` · `dismissOnboarding` · L176 `setItem` · L174 `setShowOnboarding` · L176 `window.localStorage`
- `packages/web/src/App.tsx:226` · `setRuntime` · L234 `window.sessionStorage` · L236 `removeItem` · L229 `window.localStorage` · L229 `setItem` · L226 `RuntimeConfig` · L232 `JSON.stringify` · L227 `setRuntimeState`
- `packages/web/src/App.tsx:337` · `onKeyDown` · L338 `toLowerCase` · L342 `setShowCmdK` · L339 `e.preventDefault` · L340 `setShowMcp` · L341 `setShowSettings` · L337 `KeyboardEvent` · L338 `e.metaKey` · L338 `e.ctrlKey`
- `packages/web/src/App.tsx:368` · `handleGlobalFileDrop` · L383 `dataUrl.split` · L421 `reader.readAsDataURL` · L388 `setLiveCompileStatus` · L405 `merged.length` · L407 `setActiveTab` · L383 `dataUrl.includes` · L390 `api.compileStream` · L405 `merged.map`
- `packages/web/src/App.tsx:424` · `handleQuickCompileUrl` · L428 `setLiveCompileStatus` · L445 `merged.length` · L447 `setActiveTab` · L430 `api.compileStream` · L445 `merged.map` · L424 `async` · L436 `ev.message` · L448 `openPage`
- `packages/web/src/App.tsx:456` · `switchVault` · L465 `api.getPage` · L456 `async` · L458 `setVaultId` · L464 `pageReqSeqRef.current` · L467 `setActivePage` · L477 `err.message` · L477 `String` · L456 `string`
- `packages/web/src/App.tsx:481` · `handleSavePage` · L481 `async` · L487 `setActivePage` · L492 `err.message` · L492 `String` · L481 `string` · L485 `api.savePage` · L482 `activeVaultIdRef.current` · L487 `res.page`
- `packages/web/src/App.tsx:497` · `handleAcceptProposal` · L497 `async` · L503 `setActivePage` · L497 `string` · L497 `boolean` · L500 `api.acceptProposal` · L498 `activeVaultIdRef.current` · L501 `refreshState` · L503 `res.page`
- `packages/web/src/App.tsx:508` · `handleRejectProposal` · L508 `async` · L508 `string` · L511 `api.rejectProposal` · L509 `activeVaultIdRef.current` · L512 `refreshState` · L513 `notify` · L513 `t` · L509 `targetVault`
- `packages/web/src/App.tsx:516` · `handleAcceptAllProposals` · L521 `failedCount` · L516 `async` · L521 `res.failed` · L523 `res.acceptedCount` · L516 `boolean` · L521 `length` · L523 `failed` · L519 `api.acceptAllProposals`
- `packages/web/src/App.tsx:529` · `handleOpenLocalVault` · L529 `async` · L529 `dir` · L529 `string` · L529 `schema` · L530 `api.openVault` · L531 `switchVault` · L531 `res.id` · L532 `notify`
- `packages/web/src/App.tsx:535` · `formatVaultLabel` · L535 `VaultListItem` · L536 `v.kind` · L536 `t` · L538 `v.label`
- `packages/web/src/api.ts:159` · `ApiError.constructor` · L161 `this.status` · L159 `status` · L159 `number` · L159 `message` · L159 `string` · L160 `super`
- `packages/web/src/api.ts:165` · `toRuntimePayload` · L172 `lang.toLowerCase` · L172 `document.documentElement` · L172 `startsWith` · L178 `trim` · L180 `runtime.baseUrl` · L165 `RuntimeConfig` · L180 `baseUrl` · L166 `runtime.embeddingProvider`
- `packages/web/src/api.ts:191` · `readErrorMessage` · L193 `res.text` · L194 `raw.trim` · L196 `JSON.parse` · L197 `parsed.error` · L197 `trim` · L198 `parsed.message` · L191 `async` · L191 `string`
- `packages/web/src/api.ts:208` · `req` · L214 `readErrorMessage` · L216 `res.text` · L217 `raw.trim` · L219 `JSON.parse` · L209 `fetch` · L214 `ApiError` · L214 `res.status` · L208 `async`
- `packages/web/src/api.ts:505` · `processFrame` · L510 `line.startsWith` · L512 `line.slice` · L517 `dataLines.length` · L507 `eventName` · L506 `rawFrame.split` · L514 `dataLines.push` · L518 `dataLines.join` · L521 `JSON.parse`
- `packages/web/src/components/CommandPalette.tsx:26` · `isValidHttpUrl` · L30 `parsed.hostname` · L30 `parsed.protocol` · L30 `Boolean` · L26 `string` · L26 `boolean` · L27 `test` · L29 `URL`
- `packages/web/src/components/CommandPalette.tsx:36` · `CommandPalette` · L38 `onOpenPage` · L39 `onNavigateTab` · L40 `onCompileUrl` · L41 `onOpenMcp` · L42 `onOpenSettings` · L44 `onClose` · L43 `onToggleLocale`
- `packages/web/src/components/CommandPalette.tsx:65` · `onGlobalKey` · L67 `e.preventDefault` · L68 `onClose` · L65 `KeyboardEvent` · L66 `e.key`
- `packages/web/src/components/CommandPalette.tsx:219` · `onKeyDown` · L227 `items.length` · L229 `setActiveIndex` · L223 `e.preventDefault` · L229 `Math.min` · L234 `Math.max` · L219 `React.KeyboardEvent` · L221 `e.nativeEvent` · L221 `e.keyCode`
- `packages/web/src/components/CompileAskView.tsx:35` · `detectUrlBadge` · L36 `url.trim` · L35 `string` · L35 `key` · L35 `I18nKey` · L35 `color` · L38 `i.test` · L35 `url`
- `packages/web/src/components/CompileAskView.tsx:53` · `CompileAskView` · L58 `onOpenPage` · L59 `onOpenInbox` · L60 `onOpenSettings` · L54 `vaultId` · L57 `onCompiled`
- `packages/web/src/components/CompileAskView.tsx:134` · `buildRuntimePayload` · L134 `toRuntimePayload`
- `packages/web/src/components/CompileAskView.tsx:257` · `loadFile` · L258 `setCompileError` · L277 `setUploadedFile` · L272 `result.split` · L280 `Math.max` · L280 `Math.round` · L291 `reader.readAsDataURL` · L259 `file.size` · L260 `file.name`
- `packages/web/src/components/CompileAskView.tsx:294` · `handlePickFolder` · L297 `setCompileError` · L301 `setFolderPath` · L294 `async` · L296 `setPickingFolder` · L300 `res.path` · L302 `setFolderKind` · L302 `res.suggestedSchema` · L305 `err.message`
- `packages/web/src/components/CompileAskView.tsx:311` · `submitQuestion` · L312 `qText.trim` · L319 `setAskError` · L311 `async` · L314 `setQuestion` · L318 `setAsking` · L322 `setAnswer` · L325 `err.message` · L325 `String`
- `packages/web/src/components/CompileAskView.tsx:332` · `handleAsk` · L333 `e.preventDefault` · L332 `async` · L332 `React.FormEvent` · L334 `submitQuestion`
- `packages/web/src/components/CompileAskView.tsx:736` · `shortTitle` · L736 `raw.length` · L736 `string`
- `packages/web/src/components/EvidencePanel.tsx:6` · `Rating` · L18 `className` · L8 `save` · L6 `string` · L6 `boolean` · L7 `setState` · L8 `async` · L26 `value` · L29 `key`
- `packages/web/src/components/EvidencePanel.tsx:8` · `save` · L9 `setState` · L8 `async` · L8 `string` · L11 `api.rateMemory` · L11 `vaultId`
- `packages/web/src/components/EvidencePanel.tsx:55` · `EvidencePanel` · L57 `setOpen` · L59 `className` · L66 `BookOpenCheck` · L57 `open` · L56 `useI18n` · L57 `useState` · L55 `EvidenceProps` · L63 `onClick`
- `packages/web/src/components/EvidencePanel.tsx:75` · `EvidenceResults` · L166 `event.preventDefault` · L79 `setError` · L114 `className` · L90 `String` · L143 `result.conditionMismatch` · L146 `result.requiredKeys` · L167 `event.currentTarget` · L169 `filter`
- `packages/web/src/components/GraphView.tsx:46` · `colorFor` · L46 `string`
- `packages/web/src/components/GraphView.tsx:50` · `charDisplayWidth` · L50 `string` · L50 `number` · L51 `test`
- `packages/web/src/components/GraphView.tsx:54` · `truncateDisplay` · L58 `charDisplayWidth` · L54 `maxUnits` · L54 `string` · L54 `number`
- `packages/web/src/components/GraphView.tsx:70` · `wrapLabel` · L70 `maxUnitsPerLine` · L95 `title.split` · L108 `lines.slice` · L77 `charDisplayWidth` · L80 `lines.length` · L79 `lines.push` · L115 `current.trim` · L95 `filter` · topics: wrap line space word camel case string
- `packages/web/src/components/GraphView.tsx:75` · `pushCharByChar` · L78 `maxUnitsPerLine` · L80 `lines.length` · L79 `lines.push` · L77 `charDisplayWidth` · L75 `token` · L75 `string` · L78 `currentUnits` · L81 `truncateDisplay`
- `packages/web/src/components/GraphView.tsx:136` · `GraphView` · L139 `liveCompileStatus` · L141 `onOpenInbox` · L138 `recentSlugs` · L140 `onSelectPage`
- `packages/web/src/components/GraphView.tsx:188` · `rebuildBgCache` · L189 `document.createElement` · L203 `bgGrad.addColorStop` · L190 `Math.max` · L190 `Math.round` · L192 `off.getContext` · L195 `bctx.createRadialGradient` · L190 `off.width` · L191 `off.height`
- `packages/web/src/components/GraphView.tsx:247` · `clampCoord` · L248 `Math.min` · L248 `Math.max` · L247 `number` · L248 `padX` · L248 `width` · L249 `padTop` · L249 `height` · L250 `padBot`
- `packages/web/src/components/GraphView.tsx:257` · `wake` · L261 `requestAnimationFrame` · L258 `idleFrames` · L261 `animId`
- `packages/web/src/components/GraphView.tsx:265` · `resize` · L267 `container.clientWidth` · L268 `container.clientHeight` · L267 `Math.max` · L269 `Math.round` · L266 `window.devicePixelRatio` · L269 `canvas.width` · L270 `canvas.height` · L273 `rebuildBgCache`
- `packages/web/src/components/GraphView.tsx:277` · `step` · L356 `connectedToHover.add` · L296 `Math.max` · L311 `nodeMap.get` · L335 `Math.min` · L343 `canvas.getContext` · L345 `ctx.save` · L346 `ctx.setTransform` · L349 `ctx.drawImage`
- `packages/web/src/components/GraphView.tsx:461` · `findNodeAt` · L462 `canvas.getBoundingClientRect` · L463 `rect.left` · L465 `nodes.length` · L461 `clientX` · L461 `number` · L461 `clientY` · L464 `rect.top` · L467 `n.x`
- `packages/web/src/components/GraphView.tsx:474` · `onDown` · L477 `findNodeAt` · L477 `e.clientX` · L477 `e.clientY` · L474 `MouseEvent` · L478 `startX` · L478 `startY` · L476 `e.button` · L478 `dragRef.current`
- `packages/web/src/components/GraphView.tsx:481` · `onMove` · L482 `canvas.getBoundingClientRect` · L484 `e.clientX` · L485 `e.clientY` · L490 `rect.left` · L496 `findNodeAt` · L481 `MouseEvent` · L484 `startX` · L485 `startY`
- `packages/web/src/components/GraphView.tsx:504` · `onUp` · L506 `setSelectedId` · L508 `startX` · L508 `startY` · L505 `dragRef.current` · L506 `node.id`
- `packages/web/src/components/GraphView.tsx:510` · `onBlur` · L511 `startX` · L511 `startY` · L511 `dragRef.current` · L512 `hoverRef.current`
- `packages/web/src/components/ImpactPanel.tsx:8` · `ImpactPanel` · L10 `setOpen` · L12 `className` · L10 `open` · L9 `useI18n` · L10 `useState` · L16 `onClick` · L19 `GitFork` · L21 `ChevronDown`
- `packages/web/src/components/ImpactPanel.tsx:28` · `ImpactResults` · L54 `value.lines` · L31 `setFailed` · L101 `className` · L123 `rows.map` · L54 `l.line` · L54 `l.text` · L98 `data.checks` · L28 `task`
- `packages/web/src/components/MarkdownContent.tsx:5` · `normalizeWikiSlug` · L10 `toLowerCase` · L7 `split` · L9 `trim` · L11 `replace` · L5 `string` · L8 `normalize`
- `packages/web/src/components/MarkdownContent.tsx:18` · `MarkdownContent` · L21 `activeCitationId` · L22 `onNavigate` · L23 `onSelectCitation`
- `packages/web/src/components/MarkdownContent.tsx:40` · `inline` · L40 `renderInline` · L40 `string` · L40 `onNavigate` · L40 `onSelectCitation` · L40 `citationMap` · L40 `activeCitationId`
- `packages/web/src/components/MarkdownContent.tsx:121` · `splitRow` · L127 `cell.trim` · L123 `trim` · L124 `replace` · L121 `string` · L127 `cell` · L126 `split` · L127 `map`
- `packages/web/src/components/MarkdownContent.tsx:330` · `renderInline` · L340 `text.split` · L347 `className` · L345 `part.startsWith` · L345 `part.endsWith` · L348 `part.slice` · L354 `inner.indexOf` · L355 `inner.slice` · L365 `rawTarget.trim`
- `packages/web/src/components/MermaidDiagram.tsx:8` · `loadMermaid` · L14 `suppressErrorRendering` · L33 `useMaxWidth` · L40 `primaryTextColor` · L43 `secondaryTextColor` · L46 `tertiaryTextColor` · L48 `lineColor` · L49 `textColor` · L55 `actorTextColor`
- `packages/web/src/components/MermaidDiagram.tsx:67` · `stripUnsafeCssUrls` · L70 `css.replace` · L72 `replace` · L67 `string` · L75 `rawArg.trim` · L75 `trim` · L76 `test` · L70 `noComments` · L74 `rawArg`
- `packages/web/src/components/MermaidDiagram.tsx:85` · `sanitizeMermaidSvg` · L94 `stripUnsafeCssUrls` · L86 `rawSvg.replace` · L90 `withoutStyleBlocks.replace` · L85 `string` · L88 `open` · L88 `close` · L85 `rawSvg` · L86 `withoutStyleBlocks` · topics: trim url
- `packages/web/src/components/MermaidDiagram.tsx:100` · `MermaidDiagram` · L154 `window.setTimeout` · L117 `document.getElementById` · L123 `code.trim` · L144 `window.clearTimeout` · L163 `URL.createObjectURL` · L164 `document.createElement` · L104 `setError` · L150 `writeText`
- `packages/web/src/components/MermaidDiagram.tsx:116` · `cleanupOrphan` · L117 `document.getElementById` · L117 `remove`
- `packages/web/src/components/MermaidDiagram.tsx:148` · `handleCopy` · L154 `window.setTimeout` · L153 `window.clearTimeout` · L150 `writeText` · L148 `async` · L152 `setCopied` · L151 `code` · L150 `navigator.clipboard` · L153 `copyTimerRef.current`
- `packages/web/src/components/MermaidDiagram.tsx:160` · `handleDownload` · L171 `window.setTimeout` · L163 `URL.createObjectURL` · L164 `document.createElement` · L169 `a.remove` · L171 `URL.revokeObjectURL` · L167 `appendChild` · L161 `error` · L163 `url`
- `packages/web/src/components/Modals.tsx:23` · `useEscapeClose` · L28 `window.addEventListener` · L29 `window.removeEventListener` · L26 `e.key` · L25 `onKey` · L25 `KeyboardEvent` · L24 `useEffect` · L23 `onClose`
- `packages/web/src/components/Modals.tsx:25` · `onKey` · L26 `onClose` · L25 `KeyboardEvent` · L26 `e.key`
- `packages/web/src/components/Modals.tsx:33` · `McpModal` · L55 `setLoadError` · L68 `setCopyError` · L36 `setTab` · L39 `setPackTask` · L46 `setPackError` · L51 `claudeCodeCmd` · L55 `loadError` · L56 `setAttachDir`
- `packages/web/src/components/Modals.tsx:73` · `generatePack` · L82 `taskText.trim` · L78 `setPackError` · L73 `taskText` · L84 `maxTokens` · L73 `async` · L74 `requestId.current` · L75 `setExcerpt` · L76 `setPackData`
- `packages/web/src/components/Modals.tsx:97` · `preview` · L97 `async` · L98 `requestId.current` · L99 `setExcerpt` · L102 `result.lines` · L105 `String` · L97 `string` · L101 `api.previewCitation` · L102 `map`
- `packages/web/src/components/Modals.tsx:135` · `copy` · L142 `window.setTimeout` · L141 `window.clearTimeout` · L136 `setCopyError` · L138 `writeText` · L135 `async` · L138 `Error` · L140 `setCopied` · L135 `string`
- `packages/web/src/components/Modals.tsx:148` · `handlePickAttachDir` · L150 `setAttachError` · L148 `async` · L149 `setPickingAttachDir` · L153 `res.path` · L154 `setAttachDir` · L155 `setAttachResult` · L158 `err.message` · L158 `String`
- `packages/web/src/components/Modals.tsx:164` · `handleAttachProject` · L166 `attachDir.trim` · L168 `setAttachError` · L164 `async` · L165 `filter` · L166 `selected.length` · L167 `setAttaching` · L169 `setAttachResult` · L176 `res.writtenFiles`
- `packages/web/src/components/Modals.tsx:564` · `SettingsModal` · L568 `onOpenLocalVault` · L569 `onSaved` · L570 `onClose` · L565 `vaultId` · L567 `onChange`
- `packages/web/src/components/Modals.tsx:631` · `handleTest` · L639 `api.testConnection` · L631 `async` · L636 `setTesting` · L637 `setTestResult` · L641 `res.message` · L645 `err.message` · L645 `String` · L641 `message`
- `packages/web/src/components/Modals.tsx:652` · `handleOpen` · L653 `localDir.trim` · L655 `setOpenError` · L652 `async` · L654 `setOpening` · L658 `onClose` · L660 `err.message` · L660 `String` · L657 `schema`
- `packages/web/src/components/OnboardingModal.tsx:36` · `OnboardingModal` · L40 `onClose` · L37 `activeVaultId` · L39 `onFinished`
- `packages/web/src/components/OnboardingModal.tsx:67` · `onKeyDown` · L68 `onClose` · L67 `KeyboardEvent` · L68 `e.key`
- `packages/web/src/components/OnboardingModal.tsx:114` · `handleScanUserFolders` · L126 `seenPaths.add` · L117 `setError` · L120 `setItems` · L121 `prev.filter` · L122 `preserved.map` · L125 `seenPaths.has` · L127 `merged.push` · L114 `async`
- `packages/web/src/components/OnboardingModal.tsx:140` · `toggleItem` · L144 `next.delete` · L145 `next.add` · L142 `setSelectedIds` · L143 `Set` · L140 `string` · L144 `next.has`
- `packages/web/src/components/OnboardingModal.tsx:150` · `addFolderEntry` · L151 `folderPath.trim` · L153 `items.find` · L158 `normalized.split` · L168 `setItems` · L170 `setError` · L151 `replace` · L153 `it.path` · L155 `setSelectedIds`
- `packages/web/src/components/OnboardingModal.tsx:173` · `handleAddCustom` · L174 `customPath.trim` · L176 `setCustomPath` · L175 `addFolderEntry` · L175 `customPath` · L175 `customSchema`
- `packages/web/src/components/OnboardingModal.tsx:179` · `handleBrowseNativeFolder` · L182 `setError` · L179 `async` · L181 `setPickingFolder` · L185 `res.path` · L186 `addFolderEntry` · L186 `res.suggestedSchema` · L189 `err.message` · L189 `String`
- `packages/web/src/components/OnboardingModal.tsx:197` · `handleCompileSelected` · L211 `item.sessionPaths` · L198 `selectedItems.length` · L200 `setError` · L209 `item.name` · L225 `item.suggestedSchema` · L226 `item.path` · L213 `sessionPaths` · L212 `api.distillSessions`
- `packages/web/src/components/ReviewInboxView.tsx:6` · `ReviewInboxView` · L11 `onOpenPage` · L8 `onAccept` · L9 `onReject` · L10 `onAcceptAll`
- `packages/web/src/components/ReviewInboxView.tsx:67` · `actionLabel` · L68 `t` · L67 `ReviewProposal`
- `packages/web/src/components/ReviewInboxView.tsx:70` · `statusLabel` · L71 `t` · L70 `status` · L70 `ReviewProposal`
- `packages/web/src/components/WikiView.tsx:7` · `WikiView` · L11 `onSave` · L8 `vaultId` · L10 `onNavigate`
- `packages/web/src/components/WikiView.tsx:80` · `onBeforeUnload` · L81 `e.preventDefault` · L82 `e.returnValue` · L80 `BeforeUnloadEvent`
- `packages/web/src/components/WikiView.tsx:90` · `onKeyDown` · L91 `setRailOpen` · L90 `KeyboardEvent` · L91 `e.key`
- `packages/web/src/components/WikiView.tsx:114` · `safeNavigate` · L115 `window.confirm` · L114 `string` · L115 `t` · L118 `onNavigate` · L115 `isDirty`
- `packages/web/src/components/WikiView.tsx:121` · `handleSelectCitation` · L124 `window.requestAnimationFrame` · L123 `setRailOpen` · L122 `setActiveCitation` · L125 `get` · L121 `string` · L125 `citationRefs.current` · L125 `scrollIntoView`
- `packages/web/src/components/WikiView.tsx:129` · `handleToggleCitationPreview` · L144 `res.filePath` · L144 `filePath` · L129 `async` · L131 `existing.loading` · L132 `setCitationPreview` · L144 `res.binary` · L144 `res.lines` · L129 `string`
- `packages/web/src/components/WikiView.tsx:151` · `handleSave` · L162 `window.setTimeout` · L161 `window.clearTimeout` · L154 `setSaveError` · L159 `setRemoteUpdatePending` · L151 `async` · L153 `setSaving` · L158 `setEditing` · L160 `setSavedFlash`
- `packages/web/src/i18n.tsx:575` · `detectInitialLocale` · L577 `getItem` · L579 `toLowerCase` · L577 `window.localStorage` · L579 `startsWith` · L579 `navigator.language`
- `packages/web/src/i18n.tsx:586` · `I18nProvider` · L612 `text.replaceAll` · L592 `setItem` · L592 `window.localStorage` · L599 `document.documentElement` · L600 `document.title` · L612 `String` · L587 `setLocaleState` · L589 `setLocale`
- `packages/web/src/i18n.tsx:589` · `setLocale` · L592 `window.localStorage` · L592 `setItem` · L590 `setLocaleState`
- `packages/web/src/i18n.tsx:606` · `toggleLocale` · L606 `setLocale`
- `packages/web/src/i18n.tsx:608` · `t` · L612 `text.replaceAll` · L612 `String` · L608 `key` · L608 `I18nKey` · L608 `string` · L608 `number` · L609 `text` · L611 `Object.entries`
- `packages/web/src/i18n.tsx:625` · `useI18n` · L627 `Error` · L625 `I18nContextValue` · L626 `useContext` · L626 `I18nContext`
- `packages/web/src/i18n.tsx:653` · `localizeCategory` · L653 `string`
- `packages/web/src/i18n.tsx:658` · `localizeMatchMode` · L666 `mode.toLowerCase` · L658 `string`
- `packages/web/src/i18n.tsx:669` · `localizeSeverity` · L670 `sev.toUpperCase` · L671 `sev.toLowerCase` · L669 `string`
- `packages/web/src/i18n.tsx:674` · `localizeSourceHint` · L674 `string`
- `apps/desktop/src-tauri/build.rs:1` · `main` · L2 `tauri_build` · L2 `build`
- `apps/desktop/src-tauri/src/lib.rs:8` · `run` · L19 `on_window_event` · L20 `WindowEvent` · L21 `window.try_state` · L9 `default` · L22 `lock` · L19 `window` · L19 `event` · L16 `app.manage`
- `apps/desktop/src-tauri/src/main.rs:3` · `main` · L4 `kolv_desktop_lib` · L4 `run`
- `scripts/ab/benchmark.py:11` · `main` · L13 `parser.add_mutually_exclusive_group` · L24 `parser.add_argument` · L34 `tempfile.mkdtemp` · L14 `mode.add_argument` · L30 `parser.parse_args` · L12 `argparse.ArgumentParser` · L31 `Path` · L31 `resolve`
- `scripts/ab/benchmark.py:39` · `run` · L39 `cmd` · L40 `env` · L40 `check` · L40 `subprocess.run`
- `scripts/ab/calls.py:15` · `imports` · L19 `split` · L21 `Path` · L24 `stmt.names` · L25 `name.asname` · L25 `name.name` · L15 `file` · L24 `name` · L17 `tree.body`
- `scripts/ab/calls.py:36` · `sites` · L41 `ast.iter_child_nodes` · L37 `ast.ClassDef` · L37 `isinstance` · L39 `ast.Call`
- `scripts/ab/calls.py:45` · `check` · L47 `subprocess.check_output` · L46 `json.loads`
- `scripts/ab/document-holdout.py:25` · `git` · L26 `subprocess.check_output` · L26 `decode`
- `scripts/ab/document-holdout.py:29` · `digest` · L30 `text.encode` · L29 `text` · L30 `hashlib.sha256` · L30 `hexdigest`
- `scripts/ab/document-score.mjs:20` · `assess` · L38 `defaultValue` · L21 `path.join` · L36 `topics.find` · L43 `evidence.some` · L58 `vault.close` · L43 `e.line` · L20 `async` · L21 `dir`
- `scripts/ab/evolution.mjs:61` · `run` · L76 `fs.writeFileSync` · L105 `lessonInput.set` · L109 `lessonInput.get` · L63 `path.join` · L65 `open` · L76 `c.texts` · L113 `check` · L61 `async`
- `scripts/ab/evolution.mjs:65` · `open` · L66 `root` · L67 `autoGitCommit` · L67 `schema` · L67 `name` · L66 `api.KolvVault` · L67 `v.init`
- `scripts/ab/evolution.mjs:74` · `file` · L74 `path.join` · L74 `temp`
- `scripts/ab/evolution.mjs:75` · `stage` · L76 `fs.writeFileSync` · L76 `file` · L76 `c.texts` · L75 `async` · L75 `index` · L79 `value` · L80 `autoMergeClean` · L84 `length`
- `scripts/ab/evolution.mjs:87` · `approve` · L88 `vault.acceptProposal`
- `scripts/ab/evolution.mjs:90` · `lesson` · L105 `lessonInput.set` · L109 `lessonInput.get` · L91 `key` · L91 `name` · L97 `verification` · L97 `verify` · L98 `agentName` · L99 `evidence`
- `scripts/ab/evolution.mjs:113` · `check` · L139 `maxTokens` · L127 `evidence.every` · L127 `vault.getPage` · L141 `required.filter` · L142 `forbidden.filter` · L143 `rows.push` · L123 `fulfilled.length` · L127 `e.line` · topics: string task count
- `scripts/ab/fresh-history.mjs:24` · `token` · L28 `String.fromCharCode` · L26 `randomBytes` · L27 `toString` · L28 `replace` · L28 `Number`
- `scripts/ab/fresh-history.mjs:29` · `git` · L46 `process.env` · L40 `path.join` · L30 `execFileSync` · L40 `root` · L45 `env` · L48 `os.devNull`
- `scripts/ab/fresh-history.mjs:60` · `stats`
- `scripts/ab/fresh-history.mjs:90` · `check` · L92 `files.length` · L93 `files.includes` · L93 `file` · L91 `stats.asked` · L92 `stats.answered` · L93 `stats.hit`
- `scripts/ab/function-memory.mjs:15` · `mutation` · L17 `fs.readFileSync` · L18 `createHash` · L17 `path.join` · L18 `assert.equal` · L18 `update` · L17 `c.repo` · L17 `c.source` · L18 `digest`
- `scripts/ab/function-memory.mjs:61` · `inspect` · L62 `api.recallKnowledge` · L63 `r.lessons` · L63 `some` · L63 `l.slug` · L63 `p.targetSlug` · L65 `r.stale`
- `scripts/ab/glossary.mjs:19` · `hash` · L19 `createHash` · L19 `update` · L19 `digest`
- `scripts/ab/glossary.mjs:21` · `normalized` · L21 `toLowerCase` · L21 `trim` · L21 `replace` · L21 `s.normalize`
- `scripts/ab/history/conditions.mjs:10` · `load` · L10 `JSON.parse` · L10 `fs.readFileSync` · L10 `path.join` · L10 `file`
- `scripts/ab/history/conditions.mjs:14` · `fixtures` · L15 `load` · L15 `row.topic` · L15 `row.id` · L14 `file` · L15 `row` · L15 `name` · L15 `map`
- `scripts/ab/history/conditions.mjs:19` · `call` · L19 `solution.lastIndexOf` · L19 `solution.slice`
- `scripts/ab/history/conditions.mjs:20` · `correct` · L23 `c.code` · L21 `length` · L23 `code` · L21 `report.lessons` · L22 `c.solution`
- `scripts/ab/history/conditions.mjs:24` · `recall` · L25 `recallKnowledge` · L25 `c.topic` · L25 `call`
- `scripts/ab/history/conditions.mjs:34` · `approve` · L42 `assert.equal` · L37 `c.code` · L42 `lessons.length` · L36 `root` · L37 `code` · L43 `vault.acceptProposal` · L35 `learnFromTest` · L38 `c.test`
- `scripts/ab/history/conditions.mjs:68` · `ask` · L68 `item` · L68 `recallKnowledge` · L68 `call`
- `scripts/ab/history/conditions.mjs:72` · `hint` · L73 `c.code` · L73 `file` · L73 `line` · L73 `result.sourceHint`
- `scripts/ab/history/diagnostic.py:10` · `prepare_control` · L15 `p.read_text` · L19 `p.write_text` · L17 `old.count` · L19 `old.replace` · L22 `read_text` · L18 `ValueError` · L12 `shutil.copytree` · L10 `verify`
- `scripts/ab/history/diagnostic.py:29` · `assess` · L33 `read_text` · L40 `dict` · L41 `len` · L42 `set` · L29 `verify` · L34 `s.startswith` · L33 `in` · L33 `splitlines`
- `scripts/ab/history/discover.mjs:13` · `prepare` · L19 `readFileSync` · L17 `path.join` · L71 `Object.keys` · L72 `assert.equal` · L90 `assert.ok` · L90 `verification.includes` · L71 `filter` · L72 `libraries.length`
- `scripts/ab/history/exploration.py:8` · `shell_request` · L16 `lexer.whitespace_split` · L18 `ValueError` · L12 `shlex.split` · L23 `x.strip` · L13 `len` · L15 `punctuation_chars` · L17 `tuple` · L26 `PurePosixPath`
- `scripts/ab/history/exploration.py:37` · `requests` · L38 `event.get` · L61 `sort_keys` · L46 `block.get` · L55 `args.get` · L58 `path.endswith` · L61 `json.dumps` · L54 `get` · L57 `str`
- `scripts/ab/history/exploration.py:64` · `measure` · L87 `files.add` · L90 `counts.values` · L88 `KeyError` · L88 `ValueError` · L66 `dict.fromkeys` · L73 `output.splitlines` · L74 `line.startswith` · L76 `json.loads`
- `scripts/ab/history/impact-history.mjs:18` · `unique` · L18 `Set` · L18 `slice`
- `scripts/ab/history/impact-history.mjs:19` · `files` · L20 `result.checks` · L20 `split` · L20 `result.entry` · L20 `map` · L20 `p.location`
- `scripts/ab/history/impact-history.mjs:21` · `score` · L23 `picks.filter` · L22 `unique` · L23 `picks.length` · L23 `length` · L23 `labels.has`
- `scripts/ab/history/impact-history.mjs:26` · `digest` · L27 `toLowerCase` · L28 `createHash` · L27 `path.extname` · L29 `Buffer.from` · L28 `update` · L26 `file` · L26 `text` · L28 `hash`
- `scripts/ab/history/impact-history.mjs:34` · `edited` · L41 `Buffer.byteLength` · L40 `snapshot.read` · L46 `before.get` · L47 `after.get` · L35 `change.files` · L39 `Number` · L43 `toString` · L45 `d.file` · topics: first file
- `scripts/ab/history/impact-history.mjs:56` · `replay` · L100 `String.fromCharCode` · L71 `line.split` · L98 `count.set` · L98 `count.get` · L78 `toLowerCase` · L81 `key.length` · L100 `padStart` · L80 `seen.add`
- `scripts/ab/history/impact-history.mjs:87` · `co` · L87 `coChangeFiles`
- `scripts/ab/history/impact-history.mjs:102` · `matches` · L102 `unique` · L102 `targets.has` · L102 `map`
- `scripts/ab/history/impact_score.py:10` · `implementations` · L28 `path.read_bytes` · L13 `defaultdict` · L22 `n.decorator_list` · L25 `ast.dump` · L27 `path.exists` · L28 `ast.parse` · L29 `found.items` · L17 `ast.ClassDef`
- `scripts/ab/history/impact_score.py:15` · `visit` · L22 `n.decorator_list` · L25 `ast.dump` · L17 `ast.ClassDef` · L18 `n.name` · L19 `ast.AsyncFunctionDef` · L22 `split` · L25 `append` · L22 `ast.unparse`
- `scripts/ab/history/impact_score.py:32` · `evaluate` · L51 `read_bytes` · L68 `rows.append` · L35 `ValueError` · L33 `native.read` · L41 `brief.encode` · L43 `json.loads` · L48 `guesses.append` · L53 `patch.decode`
- `scripts/ab/history/locations.py:8` · `definitions` · L9 `file.read_bytes` · L11 `name.split` · L9 `ast.parse` · L24 `n.decorator_list` · L15 `ast.ClassDef` · L15 `cls.name` · L21 `ast.AsyncFunctionDef` · L22 `n.name`
- `scripts/ab/history/locations.py:29` · `audit` · L54 `rows.append` · L32 `ValueError` · L30 `native.read` · L37 `brief.encode` · L39 `json.loads` · L52 `ast.dump` · L34 `items` · L39 `get`
- `scripts/ab/history/native.py:29` · `read` · L30 `path.read_text` · L29 `path` · L30 `json.loads`
- `scripts/ab/history/native.py:33` · `plan` · L34 `random.Random` · L35 `list` · L38 `dict` · L37 `order` · L38 `task` · L38 `client` · L38 `first` · L36 `rng.shuffle`
- `scripts/ab/history/native.py:45` · `policy` · L45 `plan_data`
- `scripts/ab/history/native.py:51` · `lesson` · L61 `args.append` · L53 `dict` · L53 `str` · L66 `capture_output` · L68 `RuntimeError` · L69 `strip` · L52 `root` · L53 `env`
- `scripts/ab/history/native.py:72` · `prepare` · L81 `tempfile.TemporaryDirectory` · L79 `archive.read_bytes` · L87 `f.read_bytes` · L92 `read_bytes` · L110 `read_text` · L80 `ValueError` · L84 `iterdir` · L87 `f.relative_to`
- `scripts/ab/history/native.py:86` · `fingerprint` · L87 `f.read_bytes` · L87 `f.relative_to` · L88 `f.is_file` · L87 `tree.rglob` · L87 `sha` · L88 `f.parts`
- `scripts/ab/history/native.py:135` · `counters` · L151 `last.get` · L154 `cacheRead` · L154 `cacheWrite` · L158 `ValueError` · L158 `KeyError` · L158 `IndexError` · L143 `u.get` · L150 `json.loads`
- `scripts/ab/history/native.py:162` · `run` · L185 `tempfile.TemporaryDirectory` · L166 `ValueError` · L195 `start_new_session` · L199 `subprocess.TimeoutExpired` · L173 `brief.encode` · L177 `json.loads` · L187 `shutil.copytree` · L191 `args.index`
- `scripts/ab/history/native.py:242` · `pair` · L244 `IDS.items` · L245 `read` · L247 `sorted` · L242 `item` · L243 `task` · L243 `client` · L247 `key` · L244 `next`
- `scripts/ab/history/native_score.py:17` · `read` · L18 `path.read_text` · L17 `path` · L18 `json.loads`
- `scripts/ab/history/native_score.py:21` · `validate` · L22 `set` · L65 `sum` · L21 `key` · L21 `client` · L43 `int` · L43 `float` · L52 `bool` · L43 `math.isfinite`
- `scripts/ab/history/native_score.py:82` · `audit` · L125 `pair.append` · L127 `iterdir` · L90 `stages.values` · L121 `actions.values` · L83 `read` · L84 `set` · L85 `values` · L88 `len`
- `scripts/ab/history/native_score.py:133` · `totals` · L135 `len` · L138 `key` · L136 `statistics.median` · L134 `sum` · L134 `in`
- `scripts/ab/history/native_score.py:153` · `aggregate` · L159 `trial.items` · L159 `sorted` · L162 `len` · L163 `totals` · L163 `range` · L168 `dict` · L172 `sum` · L157 `pair`
- `scripts/ab/history/native_score.py:191` · `score` · L196 `dict` · L191 `first` · L191 `second` · L194 `assert` · L192 `audit` · L194 `all` · L194 `in` · L196 `aggregate`
- `scripts/ab/history/results/verify.py:11` · `load` · L13 `csv.DictReader` · L12 `open` · L13 `list` · L11 `name` · L12 `encoding` · L12 `with`
- `scripts/ab/history/results/verify.py:16` · `main` · L19 `load` · L21 `len` · L21 `set` · L21 `range` · L25 `sum` · L25 `int` · L36 `sorted` · L42 `min`
- `scripts/ab/history/reverse.py:9` · `main` · L11 `parser.add_argument` · L31 `ValueError` · L13 `parser.parse_args` · L10 `argparse.ArgumentParser` · L15 `native.read` · L22 `random.Random` · L32 `native.save` · L24 `items`
- `scripts/ab/history.py:23` · `fetch` · L55 `tempfile.TemporaryDirectory` · L29 `subprocess.check_output` · L32 `archive.write_bytes` · L33 `archive.read_bytes` · L43 `patch.write_text` · L53 `patch.read_bytes` · L34 `ValueError` · L58 `iterdir`
- `scripts/ab/history.py:82` · `verify` · L84 `tempfile.TemporaryDirectory` · L125 `counts.get` · L86 `shutil.copytree` · L128 `l.split` · L85 `Path` · L91 `dict` · L92 `str` · L114 `capture_output`
- `scripts/ab/history.py:134` · `run` · L157 `tempfile.TemporaryDirectory` · L187 `patchfile.write_text` · L142 `read_text` · L160 `datetime.now` · L141 `ValueError` · L169 `start_new_session` · L175 `subprocess.TimeoutExpired` · L142 `json.loads`
- `scripts/ab/history.py:206` · `pair` · L207 `sorted` · L207 `key` · L208 `run`
- `scripts/ab/history.py:211` · `replay` · L214 `read_text` · L215 `read_bytes` · L221 `row.get` · L217 `ValueError` · L214 `json.loads` · L218 `patch.decode` · L218 `verify` · L219 `bool`
- `scripts/ab/history_score.py:9` · `read` · L10 `read_text` · L9 `group` · L9 `key` · L10 `json.loads`
- `scripts/ab/history_score.py:13` · `report` · L40 `read_bytes` · L44 `row.get` · L79 `pairs.values` · L16 `ISSUES.items` · L38 `prompt.encode` · L48 `models.add` · L50 `u.get` · L103 `json.dumps`
- `scripts/ab/incremental.mjs:14` · `read` · L14 `JSON.parse` · L14 `fs.readFileSync` · L14 `path.join` · L14 `name`
- `scripts/ab/incremental.mjs:18` · `now` · L18 `performance.now`
- `scripts/ab/incremental.mjs:19` · `elapsed` · L19 `start` · L19 `now` · L19 `toFixed`
- `scripts/ab/incremental.mjs:23` · `lookup` · L24 `api.buildContextPackAsync` · L23 `task`
- `scripts/ab/incremental.mjs:27` · `run` · L52 `line.trimStart` · L31 `indexFiles.push` · L31 `createHash` · L43 `indexStart` · L28 `path.join` · L44 `lib.indexSourceSemantics` · L46 `vault.listPages` · L31 `update`
- `scripts/ab/incremental.mjs:36` · `compile` · L43 `indexStart` · L44 `lib.indexSourceSemantics` · L46 `vault.listPages` · L36 `async` · L46 `find` · L47 `assert` · L36 `key` · L37 `start`
- `scripts/ab/learning.mjs:21` · `git` · L24 `process.env` · L23 `maxBuffer` · L22 `execFileSync` · L24 `env`
- `scripts/ab/learning.mjs:45` · `checkout` · L49 `fs.writeFileSync` · L49 `path.join` · L48 `execFileSync` · L46 `root` · L48 `input` · L46 `fs.rmSync` · L47 `fs.mkdirSync` · L48 `git`
- `scripts/ab/learning.mjs:52` · `init` · L52 `autoGitCommit` · L52 `schema` · L52 `vault.init`
- `scripts/ab/learning.mjs:53` · `compile` · L53 `async` · L54 `vault.compile` · L55 `vault.acceptProposal` · L55 `result.heldForReview` · L55 `p.id`
- `scripts/ab/learning.mjs:58` · `inspect` · L76 `row.checks` · L68 `assert.equal` · L59 `status` · L60 `key` · L60 `task` · L66 `length` · L70 `previous` · L74 `line`
- `scripts/ab/learning.mjs:87` · `capture` · L87 `c.file` · L87 `root` · L87 `code` · L87 `api.learnFromTest` · L87 `c.test`
- `scripts/ab/locations.py:16` · `controls` · L18 `TASKS.read_bytes` · L25 `TASKS.read_text` · L26 `row.split` · L28 `read_text` · L36 `rows.values` · L21 `ValueError` · L30 `symbol.split` · L31 `re.search`
- `scripts/ab/locations.py:41` · `main` · L43 `parser.add_argument` · L65 `ValueError` · L44 `parser.parse_args` · L42 `argparse.ArgumentParser` · L45 `ThreadPoolExecutor` · L46 `list` · L46 `download` · L47 `save`
- `scripts/ab/memory-history.mjs:18` · `git` · L18 `trimEnd` · L18 `execFileSync` · L18 `encoding`
- `scripts/ab/memory-history.mjs:29` · `read` · L29 `split` · L29 `file` · L29 `git`
- `scripts/ab/observe.mjs:15` · `digest` · L15 `createHash` · L15 `update`
- `scripts/ab/observe.mjs:16` · `read` · L16 `JSON.parse` · L16 `fs.readFileSync` · L16 `path.join` · L16 `file` · L16 `root`
- `scripts/ab/observe.mjs:17` · `write` · L18 `path.join` · L20 `fs.writeFileSync` · L19 `process.pid` · L17 `file` · L18 `root` · L20 `JSON.stringify` · L23 `fs.linkSync` · L25 `fs.unlinkSync`
- `scripts/ab/observe.mjs:30` · `day` · L30 `Intl.DateTimeFormat` · L30 `format` · L30 `Date` · L30 `timeZone`
- `scripts/ab/observe.mjs:33` · `git` · L38 `process.env` · L37 `maxBuffer` · L34 `execFileSync` · L33 `cmd` · L35 `encoding` · L36 `timeout` · L38 `env`
- `scripts/ab/observe.mjs:41` · `freeze` · L42 `trim` · L42 `commit` · L43 `text` · L44 `hash` · L42 `git` · L44 `digest`
- `scripts/ab/observe.mjs:46` · `observation` · L66 `floor.replace` · L57 `plan.checkedHash` · L63 `JSON.parse` · L66 `split` · L47 `commit` · L47 `text` · L47 `hash` · L65 `floor`
- `scripts/ab/observe.mjs:87` · `time` · L87 `Date.parse` · L87 `Date` · L87 `plan.start` · L87 `toISOString` · L87 `slice`
- `scripts/ab/observe.mjs:89` · `saved` · L89 `path.join` · L89 `root` · L89 `fs.existsSync`
- `scripts/ab/observe.mjs:92` · `lookup` · L93 `pathToFileURL` · L105 `toLowerCase` · L109 `previous.hash` · L94 `path.join` · L107 `vault.listProposals` · L108 `prior.find` · L139 `evidence.map` · L143 `vault.close`
- `scripts/ab/paired.py:26` · `command` · L37 `os.getenv` · L26 `client` · L26 `text`
- `scripts/ab/paired.py:72` · `usage` · L85 `os.getenv` · L73 `json.loads` · L75 `e.get` · L89 `actions.count` · L97 `u.get` · L78 `len` · L83 `dict` · L86 `input_all`
- `scripts/ab/paired.py:110` · `diff` · L125 `read_bytes` · L113 `p.relative_to` · L115 `p.is_file` · L114 `root.rglob` · L129 `changes.append` · L130 `chunks.extend` · L132 `aa.decode` · L133 `bb.decode`
- `scripts/ab/paired.py:111` · `tree` · L113 `p.relative_to` · L115 `p.is_file` · L114 `root.rglob` · L111 `root` · L116 `p.is_symlink` · L113 `as_posix` · L117 `p.parts`
- `scripts/ab/paired.py:141` · `plan` · L145 `grouped.setdefault` · L146 `grouped.values` · L149 `grouped.items` · L152 `rows.append` · L147 `ValueError` · L142 `random.Random` · L144 `sorted` · L144 `cases`
- `scripts/ab/paired.py:163` · `single` · L184 `tempfile.TemporaryDirectory` · L170 `task_root` · L171 `read_bytes` · L173 `read_text` · L187 `datetime.now` · L207 `write_text` · L172 `ValueError` · L196 `start_new_session`
- `scripts/ab/paired.py:248` · `main` · L254 `read_text` · L262 `read_bytes` · L259 `ValueError` · L250 `ap.add_argument` · L252 `ap.parse_args` · L249 `argparse.ArgumentParser` · L254 `json.loads` · L255 `cases`
- `scripts/ab/paired.py:272` · `pair` · L272 `item` · L273 `enumerate` · L274 `else` · L276 `single`
- `scripts/ab/private-history.mjs:23` · `parentSnapshot` · L52 `stripCommentsPreserveLines` · L52 `cache.set` · L55 `cache.get` · L56 `files.values` · L51 `toLowerCase` · L39 `entries.filter` · L39 `cache.has` · L41 `missing.slice`
- `scripts/ab/private-history.mjs:62` · `read` · L63 `blobsByFile.get` · L64 `toString` · L62 `file` · L63 `hash` · L64 `root` · L64 `localGit`
- `scripts/ab/private-history.mjs:68` · `clean` · L70 `replace` · L73 `trim`
- `scripts/ab/private-history.mjs:76` · `top` · L76 `Set` · L76 `slice`
- `scripts/ab/private-history.mjs:77` · `metric`
- `scripts/ab/private-history.mjs:78` · `score` · L79 `counts.n` · L80 `counts.answered` · L80 `guesses.length` · L81 `counts.top1` · L83 `counts.top3` · L84 `counts.wrong` · L81 `labels.has` · L82 `guesses.some`
- `scripts/ab/private-history.mjs:88` · `replay` · L114 `query.toLowerCase` · L118 `key.length` · L129 `indexed.length` · L90 `Math.floor` · L116 `seen.add` · L130 `changes.slice` · L89 `readChanges` · L90 `changes.length`
- `scripts/ab/private-history.mjs:187` · `fresh` · L188 `randomBytes` · L194 `randomInt` · L189 `Array.from` · L190 `files.map` · L192 `codes.map` · L200 `codes.entries` · L203 `rows.join` · L188 `toString`
- `scripts/ab/private-history.mjs:188` · `code` · L188 `randomBytes` · L188 `toString`
- `scripts/ab/release-memory.mjs:15` · `show` · L19 `process.env` · L16 `execFileSync` · L15 `file` · L17 `encoding` · L18 `timeout` · L19 `env`
- `scripts/ab/release-memory.mjs:44` · `replay` · L55 `version.minimum` · L45 `path.join` · L51 `rows.at` · L72 `evidence.some` · L75 `rows.push` · L82 `pack.trim` · L89 `vault.close` · L69 `find`
- `scripts/ab/reuse-tests.py:18` · `git` · L19 `subprocess.check_output` · L20 `env` · L20 `os.environ`
- `scripts/ab/reuse.mjs:15` · `git` · L16 `path.resolve` · L18 `process.env` · L17 `maxBuffer` · L16 `execFileSync` · L18 `env` · L16 `c.repo`
- `scripts/ab/reuse.mjs:31` · `checkout` · L34 `execFileSync` · L32 `root` · L34 `input` · L32 `fs.rmSync` · L33 `fs.mkdirSync` · L34 `git`
- `scripts/ab/reuse.mjs:37` · `init` · L37 `autoGitCommit` · L37 `schema` · L37 `vault.init`
- `scripts/ab/reuse.mjs:38` · `compile` · L47 `assert.ok` · L38 `async` · L45 `listPages` · L46 `find` · L46 `c.file` · L39 `value` · L39 `root` · L40 `autoMergeClean`
- `scripts/ab/reuse.mjs:54` · `proposal` · L59 `c.file` · L58 `verification` · L59 `code` · L59 `evidence` · L60 `agentName` · L55 `api.proposeLesson` · L56 `c.topic` · L57 `c.after`
- `scripts/ab/reuse.mjs:63` · `check` · L94 `rows.push` · L64 `version` · L65 `key` · L65 `task` · L72 `length` · L69 `api.recallKnowledge` · L70 `api.buildContextPack` · L83 `pack.includes`
- `scripts/ab/rewrite.py:17` · `expand` · L26 `tempfile.TemporaryDirectory` · L24 `cmd.index` · L20 `path.exists` · L22 `json.dumps` · L25 `time.monotonic` · L44 `json.loads` · L46 `line.startswith` · L50 `msg.index`
- `scripts/ab/score.py:18` · `read` · L19 `read_text` · L18 `path` · L19 `json.loads`
- `scripts/ab/score.py:22` · `retrieval` · L23 `tiktoken.get_encoding` · L37 `lines.index` · L52 `max_tokens` · L34 `enc.encode_ordinary` · L25 `controls.items` · L51 `statistics.mean` · L56 `results.values` · L26 `read`
- `scripts/ab/score.py:41` · `counts` · L52 `max_tokens` · L51 `statistics.mean` · L44 `dict` · L45 `len` · L46 `sum` · L49 `bool` · L50 `file_hit` · L51 `avg_tokens`
- `scripts/ab/score.py:63` · `replay` · L68 `tempfile.TemporaryDirectory` · L65 `task_root` · L67 `FileNotFoundError` · L79 `ValueError` · L70 `shutil.copytree` · L64 `cases` · L72 `st_size` · L74 `str`
- `scripts/ab/score.py:86` · `merged` · L88 `read_bytes` · L116 `text.encode` · L135 `records.append` · L126 `u.get` · L87 `read` · L89 `sorted` · L88 `assert` · L92 `key`
- `scripts/ab/score.py:139` · `change`
- `scripts/ab/score.py:143` · `compare` · L151 `statistics.mean` · L167 `random.Random` · L173 `samples.append` · L175 `samples.sort` · L149 `dict` · L150 `len` · L155 `sum` · L159 `sorted`
- `scripts/ab/score.py:182` · `summarize` · L202 `r.get` · L186 `list` · L198 `dict` · L199 `len` · L200 `sum` · L202 `bool` · L203 `sorted` · L210 `compare`
- `scripts/ab/score.py:215` · `main` · L217 `parser.add_argument` · L233 `read_text` · L234 `read_bytes` · L235 `ValueError` · L220 `parser.parse_args` · L216 `argparse.ArgumentParser` · L224 `controls.values` · L233 `json.loads`
- `scripts/ab/semantic.mjs:9` · `read` · L9 `JSON.parse` · L9 `fs.readFileSync` · L9 `path.join` · L9 `file`
- `scripts/ab/semantic.mjs:35` · `pack` · L44 `Error` · L35 `async` · L35 `buildContextPackAsync` · L36 `start` · L36 `performance.now` · L37 `fn` · L39 `out.content` · L41 `out.retrieval`
- `scripts/ab/semantic.py:15` · `prepare` · L18 `CONTROLS.read_bytes` · L22 `CONTROLS.read_text` · L16 `read_text` · L23 `tasks.values` · L34 `name.lower` · L21 `ValueError` · L16 `json.loads` · L33 `re.search`
- `scripts/ab/semantic.py:39` · `stats` · L58 `max_tokens` · L40 `len` · L41 `sum` · L43 `bool` · L45 `dict` · L56 `wrong_first` · L57 `median_tokens` · L58 `max`
- `scripts/ab/semantic.py:63` · `score` · L77 `file.read_text` · L101 `rows.setdefault` · L68 `p.read_text` · L70 `tiktoken.get_encoding` · L64 `read_text` · L108 `tasks.keys` · L108 `rows.values` · L109 `tasks.values`
- `scripts/ab/suite.py:24` · `save` · L26 `path.write_text` · L27 `sort_keys` · L27 `json.dumps` · L25 `path.parent` · L24 `path` · L27 `indent` · L25 `mkdir` · L25 `exist_ok`
- `scripts/ab/suite.py:31` · `sha` · L32 `hashlib.sha256` · L32 `hexdigest`
- `scripts/ab/suite.py:35` · `download` · L45 `tempfile.TemporaryDirectory` · L40 `blob.write_bytes` · L41 `blob.read_bytes` · L39 `urlopen` · L42 `ValueError` · L48 `iterdir` · L40 `src.read` · L46 `tarfile.open`
- `scripts/ab/suite.py:54` · `cases` · L56 `read_text` · L57 `line.strip` · L62 `line.split` · L64 `ValueError` · L57 `line.startswith` · L60 `split` · L65 `dict` · L56 `line`
- `scripts/ab/suite.py:77` · `run_probes` · L79 `removeprefix` · L79 `removesuffix` · L109 `subprocess.TimeoutExpired` · L109 `ValueError` · L108 `json.loads` · L79 `replace` · L90 `dict` · L91 `str`
- `scripts/ab/suite.py:113` · `task_root` · L113 `key`
- `scripts/ab/suite.py:117` · `build` · L132 `p.read_text` · L145 `p.write_text` · L156 `p.read_bytes` · L120 `task_root` · L122 `FileExistsError` · L140 `ValueError` · L123 `shutil.copytree` · L133 `ast.parse`
- `scripts/ab/suite.py:163` · `prepare` · L176 `records.values` · L166 `selected.values` · L167 `selected.items` · L169 `futures.items` · L164 `cases` · L165 `ThreadPoolExecutor` · L166 `list` · L166 `sorted`
- `scripts/benchmark.mjs:20` · `benchRepo` · L28 `analysis.totalLines` · L54 `queries.length` · L62 `analysis.totalFiles` · L21 `path.join` · L40 `vault.listPages` · L42 `Math.max` · L54 `vault.search` · L58 `vault.close`
- `scripts/setup-semantic.py:27` · `digest_of` · L28 `file.open` · L29 `hashlib.file_digest` · L27 `file` · L29 `hexdigest`
- `scripts/setup-semantic.py:32` · `install_weights` · L38 `tempfile.TemporaryDirectory` · L34 `files.items` · L40 `urlopen` · L45 `ValueError` · L36 `target.is_file` · L40 `part.open` · L46 `part.replace` · L35 `Path`
- `scripts/setup-semantic.py:49` · `install` · L51 `parser.add_argument` · L54 `ValueError` · L55 `parser.parse_args` · L50 `argparse.ArgumentParser` · L52 `Path.home` · L59 `venv.create` · L52 `Path` · L52 `get`

## Cross-file calls (static)

  call packages/core/src/business-terms.ts:9 @16 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/change-impact.ts:38 @40 -> packages/core/src/codebase-analyzer.ts:541
  call packages/core/src/change-impact.ts:38 @41 -> packages/core/src/source-calls.ts:160
  call packages/core/src/change-impact.ts:38 @44 -> packages/core/src/source-calls.ts:43
  call packages/core/src/change-impact.ts:38 @45 -> packages/core/src/source-calls.ts:229
  call packages/core/src/change-impact.ts:59 @65 -> packages/core/src/source-calls.ts:100
  call packages/core/src/change-impact.ts:89 @91 -> packages/core/src/source-calls.ts:100
  call packages/core/src/change-impact.ts:89 @101 -> packages/core/src/source-calls.ts:235
  call packages/core/src/change-impact.ts:98 @101 -> packages/core/src/source-calls.ts:235
  call packages/core/src/change-impact.ts:294 @310 -> packages/core/src/living-knowledge.ts:665
  call packages/core/src/change-impact.ts:294 @322 -> packages/core/src/lesson-code.ts:52
  call packages/core/src/change-impact.ts:294 @331 -> packages/core/src/project-history.ts:207
  call packages/core/src/change-impact.ts:321 @322 -> packages/core/src/lesson-code.ts:52
  call packages/core/src/codebase-analyzer.ts:173 @186 -> packages/core/src/language-profiles.ts:148
  call packages/core/src/codebase-analyzer.ts:173 @232 -> packages/core/src/language-profiles.ts:63
  call packages/core/src/codebase-analyzer.ts:173 @239 -> packages/core/src/source-locations.ts:10
  call packages/core/src/codebase-analyzer.ts:173 @259 -> packages/core/src/source-calls.ts:160
  call packages/core/src/codebase-analyzer.ts:173 @320 -> packages/core/src/source-calls.ts:253
  call packages/core/src/codebase-analyzer.ts:173 @322 -> packages/core/src/source-calls.ts:295
  call packages/core/src/codebase-analyzer.ts:255 @259 -> packages/core/src/source-calls.ts:160
  call packages/core/src/codebase-analyzer.ts:533 @534 -> packages/core/src/language-profiles.ts:250
  call packages/core/src/codebase-analyzer.ts:541 @630 -> packages/core/src/language-profiles.ts:292
  call packages/core/src/codebase-analyzer.ts:541 @650 -> packages/core/src/language-profiles.ts:416
  call packages/core/src/codebase-analyzer.ts:628 @630 -> packages/core/src/language-profiles.ts:292
  call packages/core/src/codebase-analyzer.ts:648 @650 -> packages/core/src/language-profiles.ts:416
  call packages/core/src/codebase-analyzer.ts:1236 @1297 -> packages/core/src/language-profiles.ts:99
  call packages/core/src/discovery.ts:164 @211 -> packages/core/src/codebase-analyzer.ts:141
  call packages/core/src/ingestors.ts:173 @220 -> packages/core/src/business-terms.ts:59
  call packages/core/src/ingestors.ts:173 @252 -> packages/core/src/codebase-analyzer.ts:141
  call packages/core/src/ingestors.ts:279 @297 -> packages/core/src/business-terms.ts:59
  call packages/core/src/ingestors.ts:1013 @1019 -> packages/core/src/codebase-analyzer.ts:173
  call packages/core/src/learn-from-test.ts:19 @20 -> packages/core/src/lesson-code.ts:52
  call packages/core/src/learn-from-test.ts:19 @23 -> packages/core/src/project-history.ts:16
  call packages/core/src/learn-from-test.ts:19 @26 -> packages/core/src/function-revision.ts:70
  call packages/core/src/learn-from-test.ts:48 @49 -> packages/core/src/project-history.ts:16
  call packages/core/src/learn-from-test.ts:68 @73 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/learn-from-test.ts:138 @141 -> packages/core/src/living-knowledge.ts:253
  call packages/core/src/learn-from-test.ts:165 @172 -> packages/core/src/lesson-code.ts:11
  call packages/core/src/learn-from-test.ts:165 @214 -> packages/core/src/lesson-conditions.ts:101
  call packages/core/src/learn-from-test.ts:165 @230 -> packages/core/src/markdown.ts:124
  call packages/core/src/learn-from-test.ts:165 @238 -> packages/core/src/living-knowledge.ts:309
  call packages/core/src/lesson-code.ts:11 @18 -> packages/core/src/language-profiles.ts:63
  call packages/core/src/lesson-code.ts:32 @38 -> packages/core/src/source-calls.ts:229
  call packages/core/src/lesson-code.ts:91 @101 -> packages/core/src/source-locations.ts:10
  call packages/core/src/lesson-code.ts:91 @111 -> packages/core/src/function-revision.ts:70
  call packages/core/src/lesson-code.ts:91 @140 -> packages/core/src/source-calls.ts:160
  call packages/core/src/lesson-code.ts:91 @140 -> packages/core/src/codebase-analyzer.ts:541
  call packages/core/src/lesson-code.ts:91 @162 -> packages/core/src/source-calls.ts:268
  call packages/core/src/lesson-code.ts:97 @101 -> packages/core/src/source-locations.ts:10
  call packages/core/src/lesson-code.ts:97 @111 -> packages/core/src/function-revision.ts:70
  call packages/core/src/lesson-code.ts:128 @140 -> packages/core/src/source-calls.ts:160
  call packages/core/src/lesson-code.ts:128 @140 -> packages/core/src/codebase-analyzer.ts:541
  call packages/core/src/lesson-code.ts:128 @162 -> packages/core/src/source-calls.ts:268
  call packages/core/src/lesson-code.ts:134 @140 -> packages/core/src/source-calls.ts:160
  call packages/core/src/lesson-code.ts:134 @140 -> packages/core/src/codebase-analyzer.ts:541
  call packages/core/src/lesson-conditions.ts:7 @29 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/living-knowledge.ts:26 @27 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/living-knowledge.ts:45 @48 -> packages/core/src/prose.ts:122
  call packages/core/src/living-knowledge.ts:170 @171 -> packages/core/src/markdown.ts:124
  call packages/core/src/living-knowledge.ts:170 @177 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:253 @277 -> packages/core/src/lesson-conditions.ts:7
  call packages/core/src/living-knowledge.ts:253 @287 -> packages/core/src/lesson-conditions.ts:101
  call packages/core/src/living-knowledge.ts:309 @330 -> packages/core/src/lesson-conditions.ts:101
  call packages/core/src/living-knowledge.ts:309 @332 -> packages/core/src/markdown.ts:31
  call packages/core/src/living-knowledge.ts:309 @350 -> packages/core/src/lesson-conditions.ts:109
  call packages/core/src/living-knowledge.ts:415 @424 -> packages/core/src/markdown.ts:124
  call packages/core/src/living-knowledge.ts:415 @436 -> packages/core/src/lesson-conditions.ts:109
  call packages/core/src/living-knowledge.ts:476 @477 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:480 @493 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:480 @556 -> packages/core/src/business-terms.ts:99
  call packages/core/src/living-knowledge.ts:607 @608 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:629 @653 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:665 @666 -> packages/core/src/lesson-conditions.ts:62
  call packages/core/src/living-knowledge.ts:665 @672 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:665 @673 -> packages/core/src/business-terms.ts:123
  call packages/core/src/living-knowledge.ts:665 @700 -> packages/core/src/lesson-conditions.ts:109
  call packages/core/src/living-knowledge.ts:674 @674 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:771 @779 -> packages/core/src/usage-study.ts:38
  call packages/core/src/living-knowledge.ts:771 @793 -> packages/core/src/markdown.ts:124
  call packages/core/src/living-knowledge.ts:771 @804 -> packages/core/src/business-terms.ts:7
  call packages/core/src/living-knowledge.ts:814 @842 -> packages/core/src/business-terms.ts:7
  call packages/core/src/memory-compiler.ts:268 @318 -> packages/core/src/codebase-analyzer.ts:1236
  call packages/core/src/memory-compiler.ts:398 @403 -> packages/core/src/semantic-source.ts:305
  call packages/core/src/memory-compiler.ts:398 @405 -> packages/core/src/source-locations.ts:161
  call packages/core/src/memory-compiler.ts:398 @407 -> packages/core/src/semantic-source.ts:408
  call packages/core/src/memory-compiler.ts:398 @411 -> packages/core/src/semantic-source.ts:39
  call packages/core/src/memory-compiler.ts:419 @429 -> packages/core/src/living-knowledge.ts:665
  call packages/core/src/memory-compiler.ts:419 @430 -> packages/core/src/living-knowledge.ts:814
  call packages/core/src/memory-compiler.ts:419 @439 -> packages/core/src/source-locations.ts:161
  call packages/core/src/memory-compiler.ts:419 @500 -> packages/core/src/project-history.ts:207
  call packages/core/src/memory-compiler.ts:419 @501 -> packages/core/src/source-locations.ts:165
  call packages/core/src/memory-compiler.ts:419 @505 -> packages/core/src/source-calls.ts:229
  call packages/core/src/memory-compiler.ts:419 @558 -> packages/core/src/source-calls.ts:326
  call packages/core/src/memory-distiller.ts:315 @372 -> packages/core/src/language-profiles.ts:250
  call packages/core/src/memory-distiller.ts:315 @376 -> packages/core/src/markdown.ts:31
  call packages/core/src/memory-distiller.ts:421 @425 -> packages/core/src/language-profiles.ts:250
  call packages/core/src/memory-distiller.ts:438 @445 -> packages/core/src/codebase-analyzer.ts:141
  call packages/core/src/memory-distiller.ts:438 @449 -> packages/core/src/language-profiles.ts:148
  call packages/core/src/memory-distiller.ts:438 @518 -> packages/core/src/language-profiles.ts:99
  call packages/core/src/memory-distiller.ts:647 @686 -> packages/core/src/markdown.ts:31
  call packages/core/src/memory-distiller.ts:647 @724 -> packages/core/src/llm-client.ts:108
  call packages/core/src/memory-distiller.ts:647 @759 -> packages/core/src/llm-client.ts:330
  call packages/core/src/memory-distiller.ts:1216 @1363 -> packages/core/src/llm-client.ts:108
  call packages/core/src/memory-distiller.ts:1216 @1373 -> packages/core/src/llm-client.ts:330
  call packages/core/src/project-history.ts:42 @70 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/project-history.ts:155 @163 -> packages/core/src/source-calls.ts:229
  call packages/core/src/project-history.ts:239 @245 -> packages/core/src/source-calls.ts:326
  call packages/core/src/qa.ts:30 @32 -> packages/core/src/embeddings.ts:46
  call packages/core/src/qa.ts:54 @60 -> packages/core/src/llm-client.ts:31
  call packages/core/src/qa.ts:115 @129 -> packages/core/src/llm-client.ts:108
  call packages/core/src/qa.ts:115 @133 -> packages/core/src/llm-client.ts:330
  call packages/core/src/semantic-source.ts:39 @48 -> packages/core/src/source-locations.ts:10
  call packages/core/src/semantic-source.ts:56 @61 -> packages/core/src/source-locations.ts:51
  call packages/core/src/semantic-source.ts:56 @62 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/semantic-source.ts:65 @78 -> packages/core/src/source-excerpt.ts:33
  call packages/core/src/semantic-source.ts:332 @342 -> packages/core/src/source-terms.ts:125
  call packages/core/src/semantic-source.ts:332 @352 -> packages/core/src/source-terms.ts:103
  call packages/core/src/semantic-source.ts:408 @418 -> packages/core/src/source-locations.ts:165
  call packages/core/src/source-calls.ts:160 @162 -> packages/core/src/source-locations.ts:94
  call packages/core/src/source-calls.ts:229 @231 -> packages/core/src/source-locations.ts:10
  call packages/core/src/source-excerpt.ts:9 @11 -> packages/core/src/source-locations.ts:10
  call packages/core/src/source-excerpt.ts:33 @34 -> packages/core/src/source-locations.ts:10
  call packages/core/src/source-excerpt.ts:33 @51 -> packages/core/src/source-locations.ts:94
  call packages/core/src/source-excerpt.ts:33 @51 -> packages/core/src/codebase-analyzer.ts:541
  call packages/core/src/source-excerpt.ts:55 @61 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/source-locations.ts:10 @12 -> packages/core/src/language-profiles.ts:99
  call packages/core/src/source-locations.ts:26 @27 -> packages/core/src/source-terms.ts:103
  call packages/core/src/source-locations.ts:165 @167 -> packages/core/src/source-terms.ts:125
  call packages/core/src/source-locations.ts:165 @185 -> packages/core/src/source-terms.ts:103
  call packages/core/src/subsystem-deep.ts:138 @146 -> packages/core/src/codebase-analyzer.ts:141
  call packages/core/src/subsystem-deep.ts:138 @161 -> packages/core/src/language-profiles.ts:148
  call packages/core/src/subsystem-deep.ts:138 @168 -> packages/core/src/memory-distiller.ts:438
  call packages/core/src/subsystem-deep.ts:138 @249 -> packages/core/src/language-profiles.ts:292
  call packages/core/src/subsystem-deep.ts:138 @250 -> packages/core/src/language-profiles.ts:385
  call packages/core/src/subsystem-deep.ts:138 @271 -> packages/core/src/language-profiles.ts:462
  call packages/core/src/subsystem-deep.ts:297 @313 -> packages/core/src/markdown.ts:31
  call packages/core/src/subsystem-deep.ts:297 @405 -> packages/core/src/memory-distiller.ts:116
  call packages/core/src/vault.ts:144 @155 -> packages/core/src/markdown.ts:31
  call packages/core/src/vault.ts:144 @165 -> packages/core/src/markdown.ts:124
  call packages/core/src/vault.ts:144 @167 -> packages/core/src/markdown.ts:65
  call packages/core/src/vault.ts:144 @168 -> packages/core/src/markdown.ts:78
  call packages/core/src/vault.ts:263 @265 -> packages/core/src/markdown.ts:31
  call packages/core/src/vault.ts:268 @270 -> packages/core/src/markdown.ts:31
  call packages/core/src/vault.ts:304 @322 -> packages/core/src/living-knowledge.ts:480
  call packages/core/src/vault.ts:304 @322 -> packages/core/src/lesson-code.ts:91
  call packages/core/src/vault.ts:325 @326 -> packages/core/src/lesson-code.ts:91
  call packages/core/src/vault.ts:842 @845 -> packages/core/src/living-knowledge.ts:665
  call packages/core/src/vault.ts:842 @846 -> packages/core/src/living-knowledge.ts:814
  call packages/core/src/vault.ts:842 @905 -> packages/core/src/memory-compiler.ts:87
  call packages/core/src/vault.ts:842 @906 -> packages/core/src/memory-compiler.ts:194
  call packages/core/src/vault.ts:842 @907 -> packages/core/src/memory-compiler.ts:111
  call packages/web/src/App.tsx:110 @111 -> packages/web/src/i18n.tsx:625
  call packages/web/src/App.tsx:368 @393 -> packages/web/src/api.ts:165
  call packages/web/src/App.tsx:424 @433 -> packages/web/src/api.ts:165
  call packages/web/src/components/CompileAskView.tsx:134 @134 -> packages/web/src/api.ts:165
  call packages/web/src/components/EvidencePanel.tsx:55 @56 -> packages/web/src/i18n.tsx:625
  call packages/web/src/components/EvidencePanel.tsx:75 @76 -> packages/web/src/i18n.tsx:625
  call packages/web/src/components/ImpactPanel.tsx:8 @9 -> packages/web/src/i18n.tsx:625
  call packages/web/src/components/ImpactPanel.tsx:28 @29 -> packages/web/src/i18n.tsx:625
  call packages/web/src/components/MermaidDiagram.tsx:100 @101 -> packages/web/src/i18n.tsx:625
  call packages/web/src/components/Modals.tsx:631 @639 -> packages/web/src/api.ts:165
  call packages/web/src/components/OnboardingModal.tsx:197 @215 -> packages/web/src/api.ts:165
  call scripts/ab/history/impact-history.mjs:56 @57 -> scripts/ab/private-history.mjs:68
  call scripts/ab/history/impact-history.mjs:56 @82 -> scripts/ab/private-history.mjs:23
