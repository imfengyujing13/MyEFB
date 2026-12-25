# 01 — 初始业务数据字典（机队与航线库）

## 1. 国泰航空（CPA / CX）主线全量预置机队库（共 182 架：162 客 + 20 货）
> 注：完整保留既有 81 架注册号，并补全至国泰主线 8 大机型 182 架（`A35K` 19、`A359` 31 含 `B-LQG`、`B77W` 36、`B773` 17、`A333` 41、`A21N` 18、`B748F` 14、`B744F` 6），初始停场均为 `VHHH`，无个人化硬编码备注。

### A350-1000 (`A35K`) — 共 19 架（客机）
`B-LXA`, `B-LXB`, `B-LXC`, `B-LXD`, `B-LXE`, `B-LXF`, `B-LXG`, `B-LXH`, `B-LXI`, `B-LXJ`, `B-LXK`, `B-LXL`, `B-LXM`, `B-LXN`, `B-LXO`, `B-LXP`, `B-LXQ`, `B-LXR`, `B-LXS`

### A350-900 (`A359`) — 共 31 架（客机）
`B-LRA`, `B-LRB`, `B-LRC`, `B-LRD`, `B-LRE`, `B-LRF`, `B-LRG`, `B-LRH`, `B-LRI`, `B-LRJ`, `B-LRK`, `B-LRL`, `B-LRM`, `B-LRN`, `B-LRO`, `B-LRP`, `B-LRQ`, `B-LRR`, `B-LRS`, `B-LRT`, `B-LRU`, `B-LRV`, `B-LRW`, `B-LRX`, `B-LQA`, `B-LQB`, `B-LQC`, `B-LQD`, `B-LQE`, `B-LQF`, `B-LQG`

### Boeing 777-300ER (`B77W`) — 共 36 架（客机）
`B-KPA`, `B-KPB`, `B-KPC`, `B-KPF`, `B-KPM`, `B-KPO`, `B-KQA`, `B-KQB`, `B-KQE`, `B-KQM`, `B-KPG`, `B-KPH`, `B-KPJ`, `B-KPK`, `B-KPL`, `B-KPN`, `B-KPP`, `B-KPQ`, `B-KPR`, `B-KPS`, `B-KPT`, `B-KPU`, `B-KPV`, `B-KPW`, `B-KPX`, `B-KPY`, `B-KPZ`, `B-KQC`, `B-KQD`, `B-KQF`, `B-KQG`, `B-KQH`, `B-KQJ`, `B-KQK`, `B-KQL`, `B-KQN`

### Boeing 777-300 区域高密度 (`B773`) — 共 17 架（客机）
`B-HNE`, `B-HNF`, `B-HNG`, `B-HNH`, `B-HNJ`, `B-HNK`, `B-HNL`, `B-HNM`, `B-HNN`, `B-HNO`, `B-HNP`, `B-HNQ`, `B-HNR`, `B-HNS`, `B-HNT`, `B-HNU`, `B-HNV`

### A330-300 (`A333`) — 共 41 架（客机）
`B-LAA`, `B-LAB`, `B-LAC`, `B-LAD`, `B-LAE`, `B-HLO`, `B-HLP`, `B-HLQ`, `B-HLR`, `B-HLS`, `B-HLJ`, `B-HLK`, `B-HLL`, `B-HLM`, `B-HLN`, `B-HLT`, `B-HLU`, `B-HLV`, `B-HLW`, `B-LAF`, `B-LAG`, `B-LAH`, `B-LAJ`, `B-LAK`, `B-LAL`, `B-LAM`, `B-LAN`, `B-LAO`, `B-LAP`, `B-LAQ`, `B-LBA`, `B-LBB`, `B-LBC`, `B-LBD`, `B-LBE`, `B-LBF`, `B-LBG`, `B-LBH`, `B-LBJ`, `B-LBK`, `B-LBL`

### A321neo (`A21N`) — 共 18 架（客机）
`B-HPA`, `B-HPB`, `B-HPC`, `B-HPD`, `B-HPE`, `B-HPF`, `B-HPG`, `B-HPH`, `B-HPJ`, `B-HPK`, `B-HPL`, `B-HPM`, `B-HPN`, `B-HPO`, `B-HPP`, `B-HPQ`, `B-HPR`, `B-HPS`

### Boeing 747-8F Freighter (`B748F`) — 共 14 架（全货机）
`B-LJA`, `B-LJB`, `B-LJC`, `B-LJD`, `B-LJE`, `B-LJF`, `B-LJG`, `B-LJH`, `B-LJI`, `B-LJJ`, `B-LJK`, `B-LJL`, `B-LJM`, `B-LJN`

### Boeing 747-400ERF Freighter (`B744F`) — 共 6 架（全货机）
`B-LIA`, `B-LIB`, `B-LIC`, `B-LID`, `B-LIE`, `B-LIF`

---

## 2. 初始往返航线库（全部以 `VHHH` 香港为基地，共 36 组往返 = 72 个单程航班）
> 数据治理说明：
> 1. 遵循「四级航班号编制宪章」与「航班号现实零冲突原则」（`DEC-007` / `DEC-010` / `DEC-011`）：
>    - **Tier 1 旗舰正班（27 组，3 位数）**：洲际长途干线（北美 `8xx` 7 组、欧洲 `2xx` 9 组、非洲 `7xx` 1 组、大洋洲 `1xx` 2 组）及东亚/东南亚一级核心枢纽（日本 `5xx` 3 组、韩国 `4xx` 1 组、东南亚 `6xx` 3 组、菲律宾 `9xx` 1 组）。
>    - **Tier 3 区域与旅游支线（9 组，`1xxx`）**：日本次级支线 `15xx`（3 组）、东南亚海岛与旅游支线 `16xx`（5 组）、菲律宾宿务支线 `19xx`（1 组）。
>    - **Tier 2（`2100–2999`）** 与 **Tier 4（`001–099` 货机）** 留由 OCC 动态发派超级干线加密、旺季加班与全货机任务。
> 2. 凯恩斯（`YBCS`）保留现实季节性原号 `CX147/CX146`（目的地一致）；檀香山（`PHNL`）采用非冲突 `CX809/CX808`（避开现实芝加哥 `CX806/807`）。全库 72 航段 **0 内部重号、0 跨站现实客/货黑名单冲突**。
> 3. `airlinePresets.ts` 中的国泰预设直接引用 `SEED_ROUTES`，与本表保持 100% 单源同步。

| 区域 | 分级 | 目的地城市 | 机场 ICAO / IATA | 去程航班号 | 回程航班号 | 大圆距离约 | 预计空中时间 | 备注 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **北美** | Tier 1 | 温哥华 | CYVR / YVR | CX821 | CX822 | ~5550 NM | 12h30–14h00 | 加拿大西岸旗舰正班（8xx） |
| **北美** | Tier 1 | 西雅图 | KSEA / SEA | CX855 | CX856 | ~5700 NM | 13h10–14h10 | 美西海岸旗舰正班（8xx） |
| **北美** | Tier 1 | 奥斯汀 | KAUS / AUS | CX863 | CX864 | ~7100 NM | 15h00–16h30 | 德州超远程旗舰正班（8xx） |
| **北美** | Tier 1 | 达拉斯 | KDFW / DFW | CX875 | CX876 | ~7000 NM | 15h00–16h30 | 美中部核心枢纽正班（8xx） |
| **北美** | Tier 1 | 波士顿 | KBOS / BOS | CX815 | CX816 | ~7000 NM | 15h00–16h30 | 美东旗舰正班（8xx） |
| **北美** | Tier 1 | 蒙特利尔 | CYUL / YUL | CX835 | CX836 | ~6950 NM | 14h30–16h00 | 北极跨洋旗舰正班，重型机夜间有限制（8xx） |
| **北美** | Tier 1 | 檀香山 | PHNL / HNL | CX809 | CX808 | ~4831 NM | 10h15–11h40 | 太平洋夏威夷旗舰正班，已避开芝加哥CX807；08R离场噪音消减 |
| **欧洲** | Tier 1 | 维也纳 | LOWW / VIE | CX211 | CX212 | ~4700 NM | 12h15–13h00 | 中欧旗舰正班，航路偏南（2xx） |
| **欧洲** | Tier 1 | 里斯本 | LPPT / LIS | CX221 | CX222 | ~5950 NM | 14h30–16h00 | 西欧南端旗舰正班（2xx） |
| **欧洲** | Tier 1 | 都柏林 | EIDW / DUB | CX225 | CX226 | ~5200 NM | 13h30–15h00 | 爱尔兰旗舰正班（2xx） |
| **欧洲** | Tier 1 | 伊斯坦布尔 | LTFM / IST | CX241 | CX242 | ~4323 NM | 10h15–11h10 | 欧亚枢纽新机场正班（2xx） |
| **欧洲** | Tier 1 | 雅典 | LGAV / ATH | CX245 | CX246 | ~4592 NM | 10h40–11h45 | 南欧地中海旗舰正班（2xx） |
| **欧洲** | Tier 1 | 奥斯陆 | ENGM / OSL | CX265 | CX266 | ~4650 NM | 12h00–13h30 | 北欧挪威旗舰正班（2xx） |
| **欧洲** | Tier 1 | 斯德哥尔摩 | ESSA / ARN | CX275 | CX276 | ~4850 NM | 12h30–13h20 | 北欧瑞典旗舰正班（2xx） |
| **欧洲** | Tier 1 | 赫尔辛基 | EFHK / HEL | CX281 | CX282 | ~4750 NM | 12h00–13h30 | 芬兰偏北航路正班（2xx） |
| **欧洲** | Tier 1 | 哥本哈根 | EKCH / CPH | CX205 | CX206 | ~4900 NM | 12h40–14h10 | 北欧丹麦旗舰正班（2xx） |
| **非洲** | Tier 1 | 开普敦 | FACT / CPT | CX743 | CX744 | ~6380 NM | 14h30–16h00 | 南非跨洋旗舰正班（7xx） |
| **大洋洲** | Tier 1 | 凯恩斯 | YBCS / CNS | CX147 | CX146 | ~3030 NM | 06h15–06h45 | 昆士兰，现实凯恩斯季节性原号，22:00-06:00 噪音消减 |
| **大洋洲** | Tier 1 | 奥克兰 | NZAA / AKL | CX185 | CX186 | ~4951 NM | 10h50–11h20 | 大洋洲长途干线正班（1xx） |
| **日韩** | Tier 1 | 东京成田 | RJAA / NRT | CX517 | CX518 | ~1600 NM | 04h00–04h45 | 日本一级核心枢纽正班（5xx） |
| **日韩** | Tier 1 | 东京羽田 | RJTT / HND | CX545 | CX546 | ~1570 NM | 03h50–04h35 | 日本一级商务枢纽正班（5xx） |
| **日韩** | Tier 1 | 大阪关西 | RJBB / KIX | CX561 | CX562 | ~1340 NM | 03h30–04h10 | 关西一级核心枢纽正班（5xx） |
| **日韩** | Tier 3 | 名古屋 | RJGG / NGO | CX1535 | CX1536 | ~1420 NM | 03h40–04h20 | 日本中部区域支线（15xx） |
| **日韩** | Tier 3 | 福冈 | RJFF / FUK | CX1515 | CX1516 | ~1100 NM | 03h00–03h40 | 九州区域支线（15xx） |
| **日韩** | Tier 3 | 札幌新千岁 | RJCC / CTS | CX1583 | CX1584 | ~1850 NM | 04h30–05h15 | 北海道旅游区域支线（15xx） |
| **日韩** | Tier 1 | 首尔仁川 | RKSI / ICN | CX435 | CX436 | ~1120 NM | 03h10–03h50 | 韩国一级核心枢纽正班（4xx） |
| **东南亚** | Tier 1 | 新加坡 | WSSS / SIN | CX651 | CX652 | ~1380 NM | 03h40–04h10 | 东南亚一级核心枢纽正班（6xx） |
| **东南亚** | Tier 1 | 吉隆坡 | WMKK / KUL | CX621 | CX622 | ~1370 NM | 03h40–04h10 | 马来西亚一级核心枢纽正班（6xx） |
| **东南亚** | Tier 3 | 沙巴（亚庇） | WBKK / BKI | CX1637 | CX1638 | ~990 NM | 02h50–03h15 | 东马旅游支线（16xx） |
| **东南亚** | Tier 1 | 曼谷素万那普 | VTBS / BKK | CX615 | CX616 | ~910 NM | 02h40–03h05 | 泰国一级核心枢纽正班（6xx） |
| **东南亚** | Tier 3 | 普吉 | VTSP / HKT | CX1657 | CX1658 | ~1240 NM | 03h20–03h50 | 泰国海岛旅游支线（16xx） |
| **东南亚** | Tier 3 | 清迈 | VTCC / CNX | CX1667 | CX1668 | ~850 NM | 02h30–03h00 | 泰北旅游支线（16xx） |
| **东南亚** | Tier 3 | 河内 | VVNB / HAN | CX1677 | CX1678 | ~460 NM | 01h45–02h10 | 越南短途区域支线（16xx） |
| **东南亚** | Tier 3 | 富国岛 | VVPQ / PQC | CX1687 | CX1688 | ~1050 NM | 02h55–03h25 | 越南海岛旅游支线（16xx） |
| **东南亚** | Tier 1 | 马尼拉 | RPLL / MNL | CX915 | CX916 | ~610 NM | 02h00–02h25 | 菲律宾一级核心枢纽正班（9xx） |
| **东南亚** | Tier 3 | 宿务 | RPVM / CEB | CX1927 | CX1928 | ~920 NM | 02h40–03h10 | 菲律宾旅游支线（19xx） |
