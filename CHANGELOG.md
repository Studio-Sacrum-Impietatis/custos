# Changelog

## [0.3.0](https://github.com/Studio-Sacrum-Impietatis/custos/compare/v0.2.0...v0.3.0) (2026-12-24)


### ⚠ BREAKING CHANGES

* **collector:** agy and grok are no longer on by default. To keep them, add `{ "type": "agy" }` or `{ "type": "grok" }` to `providers` in `custos.config.json`. If you run the collector from crontab with `*/5`, change the line to `@reboot ... --every 300`, because a new process reads the plan name every time.

### Features

* **collector:** stop querying account services on every cycle ([#35](https://github.com/Studio-Sacrum-Impietatis/custos/issues/35)) ([d27ba7d](https://github.com/Studio-Sacrum-Impietatis/custos/commit/d27ba7da2f2ceb3cb7aff50d6b6d9f4c269ca636)), refs [#34](https://github.com/Studio-Sacrum-Impietatis/custos/issues/34)

## [0.2.0](https://github.com/Studio-Sacrum-Impietatis/custos/compare/v0.1.1...v0.2.0) (2026-12-24)


### Features

* **collector:** read the Claude plan name from claude auth status ([#29](https://github.com/Studio-Sacrum-Impietatis/custos/issues/29)) ([fc4d3a2](https://github.com/Studio-Sacrum-Impietatis/custos/commit/fc4d3a201680f93c16fee984acca00b6bb171b5d))


### Bug Fixes

* **collector:** accept a real usage drop in the same window ([#27](https://github.com/Studio-Sacrum-Impietatis/custos/issues/27)) ([a5059e3](https://github.com/Studio-Sacrum-Impietatis/custos/commit/a5059e3e65487cdb4a2fe9ee5205c528f4f903c5))
* **collector:** detect a new response by the session's own token counts ([#32](https://github.com/Studio-Sacrum-Impietatis/custos/issues/32)) ([c5b8581](https://github.com/Studio-Sacrum-Impietatis/custos/commit/c5b85817b6008ff1346742b32b3c54cb04fa15fe))
* **collector:** never let a typed plan name hide the real one ([#31](https://github.com/Studio-Sacrum-Impietatis/custos/issues/31)) ([e68c612](https://github.com/Studio-Sacrum-Impietatis/custos/commit/e68c61268b99136cf5b450642d74950131cea4de))

## [0.1.1](https://github.com/Studio-Sacrum-Impietatis/custos/compare/v0.1.0...v0.1.1) (2026-12-19)


### Bug Fixes

* warn about terminal windows in the MCP texts and the Windows installer ([#23](https://github.com/Studio-Sacrum-Impietatis/custos/issues/23)) ([fea7b35](https://github.com/Studio-Sacrum-Impietatis/custos/commit/fea7b35cb6738e2674f0dfd7e8537af3c51b8c07))

## 0.1.0 (2026-12-19)


### Features

* add usage collector, Worker dashboard and MCP server ([#2](https://github.com/Studio-Sacrum-Impietatis/custos/issues/2)) ([cd48f68](https://github.com/Studio-Sacrum-Impietatis/custos/commit/cd48f683103e50e6467d0a15b57663d35746c11d)), refs [#1](https://github.com/Studio-Sacrum-Impietatis/custos/issues/1)
* show plan labels, last model and models per limit ([#6](https://github.com/Studio-Sacrum-Impietatis/custos/issues/6)) ([2d3d3a0](https://github.com/Studio-Sacrum-Impietatis/custos/commit/2d3d3a01b9f553ec940f834bc4b31d5f0458c1b9)), refs [#5](https://github.com/Studio-Sacrum-Impietatis/custos/issues/5)
* **worker:** accept a hashed read token and a separate cookie key ([#4](https://github.com/Studio-Sacrum-Impietatis/custos/issues/4)) ([e4f87e7](https://github.com/Studio-Sacrum-Impietatis/custos/commit/e4f87e74f5ed05f11f8bc5cccec00063bb4a3093)), refs [#3](https://github.com/Studio-Sacrum-Impietatis/custos/issues/3)
* **worker:** dashboard pass from the design review ([#8](https://github.com/Studio-Sacrum-Impietatis/custos/issues/8)) ([59f6a5d](https://github.com/Studio-Sacrum-Impietatis/custos/commit/59f6a5da8278ea4effeb04bed15f0c66a82643a9)), refs [#7](https://github.com/Studio-Sacrum-Impietatis/custos/issues/7)


### Bug Fixes

* address findings from the security re-review ([#10](https://github.com/Studio-Sacrum-Impietatis/custos/issues/10)) ([e8ba65b](https://github.com/Studio-Sacrum-Impietatis/custos/commit/e8ba65b12c76aaf361cd068ead166e9c39236632)), refs [#9](https://github.com/Studio-Sacrum-Impietatis/custos/issues/9)
* **collector:** keep newer status line values and end timed-out process trees ([#14](https://github.com/Studio-Sacrum-Impietatis/custos/issues/14)) ([7850c30](https://github.com/Studio-Sacrum-Impietatis/custos/commit/7850c3073fbfb829af40642b4475b4ba33dfc072))
* **collector:** stop the agy update check from opening a terminal window ([#12](https://github.com/Studio-Sacrum-Impietatis/custos/issues/12)) ([baf99c2](https://github.com/Studio-Sacrum-Impietatis/custos/commit/baf99c212569f9dd224a04a5f1d3eea974df711e))
