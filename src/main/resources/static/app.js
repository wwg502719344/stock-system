(() => {
    'use strict';

    const UP = '#ef4b5b';
    const DOWN = '#22b07d';
    const FLAT = '#c9d3df';

    const state = {
        current: null,
        currentQuote: null,
        view: 'market',
        tab: 'minute',
        klineLimit: 250,
        watchSymbols: new Set(),
        chart: null,
        tick: 0,
        toastTimer: null,
        searchTimer: null,
        suggestions: [],
        overviewErrorShown: false,
        calcMode: 'stock',
        riskStock: null,
        riskSuggestions: [],
        riskStockTimer: null,
    };

    const $ = (id) => document.getElementById(id);

    window.addEventListener('DOMContentLoaded', init);

    function init() {
        bindEvents();
        bindRiskTools();
        loadOverview();
        loadWatchlist();
        handleRoute();
        setInterval(tick, 15000);
    }

    function handleRoute() {
        const hash = location.hash.slice(1).toLowerCase();
        if (hash === 'risk') {
            switchView('risk', false);
        } else if (/^(sh|sz|bj)\d{6}$/.test(hash)) {
            selectStock(hash, false);
        } else {
            switchView('market', false);
        }
    }

    function bindEvents() {
        $('mainNav').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-view]');
            if (button) {
                switchView(button.dataset.view);
            }
        });

        const input = $('searchInput');
        input.addEventListener('input', () => {
            clearTimeout(state.searchTimer);
            const query = input.value.trim();
            if (!query) {
                hideSuggest();
                return;
            }
            state.searchTimer = setTimeout(() => runSearch(query), 220);
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                const first = state.suggestions[0];
                if (first) {
                    input.value = '';
                    hideSuggest();
                    selectStock(first.symbol);
                } else if (input.value.trim()) {
                    selectStock(input.value.trim());
                    input.value = '';
                    hideSuggest();
                }
            } else if (event.key === 'Escape') {
                hideSuggest();
            }
        });
        document.addEventListener('click', (event) => {
            if (!$('searchBox').contains(event.target)) {
                hideSuggest();
            }
        });

        $('refreshBtn').addEventListener('click', async () => {
            await Promise.all([loadOverview(true), loadWatchlist(true)]);
            if (state.current) {
                await selectStock(state.current, false);
            }
            toast('行情已刷新');
        });

        $('watchBtn').addEventListener('click', toggleWatch);

        $('chartTabs').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-tab]');
            if (!button) {
                return;
            }
            state.tab = button.dataset.tab;
            [...$('chartTabs').children].forEach((item) => item.classList.toggle('active', item === button));
            $('klineRange').hidden = state.tab !== 'kline';
            loadChart();
        });

        $('klineRange').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-range]');
            if (!button) {
                return;
            }
            state.klineLimit = Number(button.dataset.range);
            [...$('klineRange').children].forEach((item) => item.classList.toggle('active', item === button));
            loadChart();
        });

        document.querySelectorAll('.empty-tags span').forEach((span) => {
            span.addEventListener('click', () => {
                selectStock(span.textContent.trim().split(/\s+/)[0]);
            });
        });

        window.addEventListener('resize', () => {
            if (state.chart) {
                state.chart.resize();
            }
        });

        window.addEventListener('hashchange', handleRoute);
    }

    async function api(path, options = {}) {
        const response = await fetch(path, {
            headers: {'Accept': 'application/json'},
            ...options,
        });
        if (!response.ok) {
            let message = '请求失败（' + response.status + '）';
            try {
                const data = await response.json();
                if (data && data.message) {
                    message = data.message;
                }
            } catch (ignored) {
                // 保持默认错误提示
            }
            throw new Error(message);
        }
        if (response.status === 204) {
            return null;
        }
        return response.json();
    }

    async function loadOverview(silent = false) {
        try {
            const data = await api('/api/market/overview');
            renderIndices(data.indices || []);
            renderRank(data.gainers || [], data.losers || []);
            state.overviewErrorShown = false;
        } catch (error) {
            if (!silent && !state.overviewErrorShown) {
                toast('市场概览获取失败：' + error.message);
                state.overviewErrorShown = true;
            }
        }
    }

    async function loadWatchlist(silent = false) {
        try {
            const entries = await api('/api/watchlist');
            state.watchSymbols = new Set(entries.map((entry) => entry.symbol));
            renderWatchlist(entries);
            updateWatchButton();
            highlightWatch();
        } catch (error) {
            if (!silent) {
                toast('自选股加载失败：' + error.message);
            }
        }
    }

    async function selectStock(rawSymbol, updateHash = true) {
        const symbol = normalizeSymbol(rawSymbol);
        if (!symbol) {
            return;
        }
        if (state.view !== 'market') {
            switchView('market', false);
        }
        state.current = symbol;
        if (updateHash) {
            history.replaceState(null, '', '#' + symbol);
        }
        hideSuggest();

        $('emptyState').hidden = true;
        $('stockView').hidden = false;
        highlightWatch();

        try {
            const quote = await api('/api/stocks/' + symbol + '/quote');
            if (state.current !== symbol) {
                return;
            }
            state.currentQuote = quote;
            renderQuote(quote);
            updateWatchButton();
            await loadChart();
        } catch (error) {
            toast(error.message);
        }
    }

    function renderQuote(quote) {
        const trend = trendClass(quote.changePercent);
        $('stockName').textContent = quote.name;
        $('stockCode').textContent = quote.symbol.toUpperCase() + ' · ' + marketLabel(quote.symbol);
        $('quoteTime').textContent = quote.time ? '更新 ' + quote.time : '';
        $('stockPrice').textContent = fmtNum(quote.price);
        $('stockPrice').className = 'price ' + trend;

        const change = $('stockChange');
        change.innerHTML = '';
        const diff = el('span', 'change-chip ' + trend, signed(quote.change));
        const percent = el('span', trend, signed(quote.changePercent) + '%');
        change.append(diff, percent);

        renderStats(quote);
    }

    function renderStats(quote) {
        const stats = [
            ['今开', fmtNum(quote.open)],
            ['昨收', fmtNum(quote.prevClose)],
            ['最高', fmtNum(quote.high)],
            ['最低', fmtNum(quote.low)],
            ['成交量', fmtVolume(quote.volume) + '手'],
            ['成交额', fmtAmount(quote.amount)],
            ['换手率', fmtNum(quote.turnoverRate) + '%'],
            ['振幅', fmtNum(quote.amplitude) + '%'],
            ['市盈率', fmtNum(quote.pe)],
            ['市净率', fmtNum(quote.pb)],
            ['总市值', fmtCap(quote.marketCap)],
            ['流通市值', fmtCap(quote.floatCap)],
        ];
        const grid = $('statGrid');
        grid.innerHTML = '';
        stats.forEach(([label, value]) => {
            const cell = el('div', 'stat-cell');
            cell.append(el('span', 'stat-label', label), el('span', 'stat-value', value));
            grid.append(cell);
        });
    }

    function renderIndices(indices) {
        const bar = $('indexBar');
        bar.innerHTML = '';
        indices.forEach((quote) => {
            const item = el('div', 'index-item');
            const trend = trendClass(quote.changePercent);
            item.append(
                el('span', 'idx-name', quote.name),
                el('span', 'idx-price ' + trend, fmtNum(quote.price)),
                el('span', 'idx-pct ' + trend, signed(quote.changePercent) + '%')
            );
            item.addEventListener('click', () => selectStock(quote.symbol));
            bar.append(item);
        });
    }

    function renderRank(gainers, losers) {
        const box = $('rankLists');
        box.innerHTML = '';
        box.append(rankSection('涨幅榜', gainers, 'up'));
        box.append(rankSection('跌幅榜', losers, 'down'));
    }

    function rankSection(title, list, trend) {
        const section = el('div', 'rank-section');
        section.append(el('h3', 'rank-title', title));
        if (!list.length) {
            section.append(el('div', 'side-placeholder', '暂无数据'));
            return section;
        }
        list.forEach((quote, index) => {
            const row = el('div', 'rank-row');
            row.append(
                el('span', 'rank-no', String(index + 1)),
                el('span', 'rank-name', quote.name),
                el('span', 'rank-pct ' + trend, signed(quote.changePercent) + '%')
            );
            row.addEventListener('click', () => selectStock(quote.symbol));
            section.append(row);
        });
        return section;
    }

    function renderWatchlist(entries) {
        const list = $('watchList');
        list.innerHTML = '';
        if (!entries.length) {
            list.append(el('div', 'side-placeholder', '暂无自选股，搜索股票后点击「加自选」'));
            return;
        }
        entries.forEach((entry) => {
            const item = el('div', 'watch-item');
            item.dataset.symbol = entry.symbol;
            if (entry.symbol === state.current) {
                item.classList.add('active');
            }

            const main = el('div', 'wi-main');
            main.append(
                el('span', 'wi-name', entry.name || entry.symbol),
                el('span', 'wi-code', entry.code || entry.symbol.toUpperCase())
            );

            const quote = entry.quote;
            const trend = quote ? trendClass(quote.changePercent) : 'flat';
            const quoteBox = el('div', 'wi-quote');
            quoteBox.append(
                el('span', 'wi-price ' + trend, quote ? fmtNum(quote.price) : '--'),
                el('span', 'wi-pct ' + trend, quote ? signed(quote.changePercent) + '%' : '--')
            );

            const remove = el('button', 'wi-remove', '×');
            remove.title = '移出自选';
            remove.addEventListener('click', async (event) => {
                event.stopPropagation();
                await removeWatch(entry.symbol, false);
            });

            item.append(main, quoteBox, remove);
            item.addEventListener('click', () => selectStock(entry.symbol));
            list.append(item);
        });
    }

    async function toggleWatch() {
        if (!state.current) {
            return;
        }
        const symbol = state.current;
        const watched = state.watchSymbols.has(symbol);
        try {
            await api('/api/watchlist/' + symbol, {method: watched ? 'DELETE' : 'POST'});
            toast(watched ? '已移出自选' : '已加入自选');
            await loadWatchlist(true);
            updateWatchButton();
        } catch (error) {
            toast(error.message);
        }
    }

    async function removeWatch(symbol, notFound = false) {
        try {
            await api('/api/watchlist/' + symbol, {method: 'DELETE'});
            if (!notFound) {
                toast('已移出自选');
            }
            await loadWatchlist(true);
            updateWatchButton();
        } catch (error) {
            toast(error.message);
        }
    }

    function updateWatchButton() {
        const button = $('watchBtn');
        if (!state.current) {
            return;
        }
        const watched = state.watchSymbols.has(state.current);
        button.textContent = watched ? '★ 已自选' : '☆ 加自选';
        button.classList.toggle('active', watched);
    }

    function highlightWatch() {
        document.querySelectorAll('.watch-item').forEach((item) => {
            item.classList.toggle('active', item.dataset.symbol === state.current);
        });
    }

    async function runSearch(query) {
        try {
            const items = await api('/api/stocks/search?q=' + encodeURIComponent(query));
            state.suggestions = items;
            renderSuggest(items);
        } catch (error) {
            hideSuggest();
        }
    }

    function renderSuggest(items) {
        const box = $('suggestList');
        box.innerHTML = '';
        if (!items.length) {
            box.append(el('div', 'suggest-empty', '未找到匹配的股票'));
            box.hidden = false;
            return;
        }
        items.slice(0, 12).forEach((item) => {
            const row = el('div', 'suggest-item');
            row.append(el('span', 'name', item.name), el('span', 'code', item.symbol.toUpperCase()));
            row.addEventListener('click', () => {
                $('searchInput').value = '';
                hideSuggest();
                selectStock(item.symbol);
            });
            box.append(row);
        });
        box.hidden = false;
    }

    function hideSuggest() {
        $('suggestList').hidden = true;
        state.suggestions = [];
    }

    async function loadChart(silent = false) {
        if (!state.current) {
            return;
        }
        const symbol = state.current;
        try {
            if (state.tab === 'minute') {
                const data = await api('/api/stocks/' + symbol + '/minute');
                if (state.current !== symbol) {
                    return;
                }
                drawMinute(data);
                $('chartHint').textContent = data.date
                    ? '分时 · ' + data.date + ' · 数据来源：腾讯财经'
                    : '分时 · 数据来源：腾讯财经';
            } else {
                const data = await api('/api/stocks/' + symbol + '/kline?limit=' + state.klineLimit);
                if (state.current !== symbol) {
                    return;
                }
                drawKline(data);
                $('chartHint').textContent =
                    '日K（前复权）· ' + data.length + ' 根 · 数据来源：腾讯财经';
            }
        } catch (error) {
            if (!silent) {
                toast(error.message);
            }
        }
    }

    function ensureChart() {
        if (!state.chart) {
            state.chart = echarts.init($('chart'));
        }
        return state.chart;
    }

    function renderChart(option) {
        const chart = ensureChart();
        requestAnimationFrame(() => {
            chart.resize();
            chart.setOption(option, true);
        });
    }

    function drawMinute(data) {
        const points = data.points || [];
        if (!points.length) {
            renderChart({
                backgroundColor: 'transparent',
                title: {
                    text: '暂无分时数据',
                    left: 'center',
                    top: '42%',
                    textStyle: {color: '#7d8b9e', fontSize: 14, fontWeight: 'normal'},
                },
            });
            return;
        }

        const times = points.map((point) => point.time);
        const prices = points.map((point) => point.price);
        const averages = points.map((point) => point.avgPrice || point.price);
        const volumes = points.map((point) => point.volume);
        const base = data.prevClose || prices[0];
        const last = prices[prices.length - 1];
        const rising = last >= base;
        const color = rising ? UP : DOWN;
        const areaColor = rising ? 'rgba(239, 75, 91, 0.30)' : 'rgba(34, 176, 125, 0.30)';
        const labelInterval = Math.max(1, Math.ceil(times.length / 8));

        renderChart({
            animation: false,
            backgroundColor: 'transparent',
            textStyle: {color: '#8b98a9', fontSize: 11},
            tooltip: {
                trigger: 'axis',
                backgroundColor: 'rgba(15, 21, 30, 0.96)',
                borderColor: '#263244',
                textStyle: {color: '#dbe4f0', fontSize: 12},
                formatter: (params) => {
                    const index = params[0].dataIndex;
                    const point = points[index];
                    const change = base ? ((point.price - base) / base) * 100 : 0;
                    return '<div style="font-weight:600">' + point.time + '</div>'
                        + '<div>价格 ' + fmtNum(point.price) + '（' + signed(change) + '%）</div>'
                        + '<div>均价 ' + fmtNum(point.avgPrice) + '</div>'
                        + '<div>成交量 ' + fmtVolume(point.volume) + '手</div>';
                },
            },
            grid: [
                {left: 60, right: 20, top: 18, height: '56%'},
                {left: 60, right: 20, top: '73%', height: '15%'},
            ],
            xAxis: [
                {
                    type: 'category',
                    data: times,
                    boundaryGap: false,
                    axisLine: {lineStyle: {color: '#263244'}},
                    axisTick: {show: false},
                    axisLabel: {color: '#7d8b9e', interval: labelInterval},
                    splitLine: {show: false},
                },
                {
                    type: 'category',
                    data: times,
                    gridIndex: 1,
                    boundaryGap: false,
                    axisLine: {lineStyle: {color: '#263244'}},
                    axisTick: {show: false},
                    axisLabel: {show: false},
                    splitLine: {show: false},
                },
            ],
            yAxis: [
                {
                    scale: true,
                    splitLine: {lineStyle: {color: '#1a2432'}},
                    axisLabel: {color: '#7d8b9e', formatter: (value) => Number(value).toFixed(2)},
                },
                {
                    gridIndex: 1,
                    splitLine: {show: false},
                    axisLabel: {show: false},
                },
            ],
            series: [
                {
                    name: '价格',
                    type: 'line',
                    data: prices,
                    symbol: 'none',
                    lineStyle: {width: 1.6, color: color},
                    areaStyle: {
                        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            {offset: 0, color: areaColor},
                            {offset: 1, color: 'rgba(10, 14, 20, 0)'},
                        ]),
                    },
                    markLine: {
                        silent: true,
                        symbol: 'none',
                        label: {
                            formatter: '昨收 ' + fmtNum(base),
                            color: '#7d8b9e',
                            position: 'insideEndTop',
                        },
                        lineStyle: {color: '#5c6b80', type: 'dashed', width: 1},
                        data: [{yAxis: base}],
                    },
                },
                {
                    name: '均价',
                    type: 'line',
                    data: averages,
                    symbol: 'none',
                    lineStyle: {width: 1, color: '#f0b90b'},
                },
                {
                    name: '成交量',
                    type: 'bar',
                    xAxisIndex: 1,
                    yAxisIndex: 1,
                    barMaxWidth: 4,
                    data: volumes.map((value, index) => ({
                        value: value,
                        itemStyle: {
                            color: prices[index] >= (index === 0 ? base : prices[index - 1]) ? UP : DOWN,
                        },
                    })),
                },
            ],
        });
    }

    function drawKline(rows) {
        if (!rows.length) {
            renderChart({
                backgroundColor: 'transparent',
                title: {
                    text: '暂无K线数据',
                    left: 'center',
                    top: '42%',
                    textStyle: {color: '#7d8b9e', fontSize: 14, fontWeight: 'normal'},
                },
            });
            return;
        }

        const dates = rows.map((row) => row.date);
        const candles = rows.map((row) => [row.open, row.close, row.low, row.high]);
        const volumes = rows.map((row) => ({
            value: row.volume,
            itemStyle: {color: row.close >= row.open ? UP : DOWN},
        }));

        const movingAverage = (days) => rows.map((_, index) => {
            if (index < days - 1) {
                return '-';
            }
            let sum = 0;
            for (let i = index - days + 1; i <= index; i += 1) {
                sum += rows[i].close;
            }
            return Number((sum / days).toFixed(2));
        });

        const zoomStart = Math.max(0, 100 - Math.round((120 / rows.length) * 100));

        renderChart({
            animation: false,
            backgroundColor: 'transparent',
            textStyle: {color: '#8b98a9', fontSize: 11},
            tooltip: {
                trigger: 'axis',
                axisPointer: {type: 'cross'},
                backgroundColor: 'rgba(15, 21, 30, 0.96)',
                borderColor: '#263244',
                textStyle: {color: '#dbe4f0', fontSize: 12},
                formatter: (params) => {
                    const index = params[0].dataIndex;
                    const row = rows[index];
                    const change = row.open ? ((row.close - row.open) / row.open) * 100 : 0;
                    return '<div style="font-weight:600">' + row.date + '</div>'
                        + '<div>开 ' + fmtNum(row.open) + '　收 ' + fmtNum(row.close) + '</div>'
                        + '<div>高 ' + fmtNum(row.high) + '　低 ' + fmtNum(row.low) + '</div>'
                        + '<div>涨跌 ' + signed(change) + '%　量 ' + fmtVolume(row.volume) + '手</div>';
                },
            },
            axisPointer: {link: [{xAxisIndex: 'all'}]},
            grid: [
                {left: 60, right: 20, top: 18, height: '54%'},
                {left: 60, right: 20, top: '70%', height: '15%'},
            ],
            xAxis: [
                {
                    type: 'category',
                    data: dates,
                    axisLine: {lineStyle: {color: '#263244'}},
                    axisTick: {show: false},
                    axisLabel: {color: '#7d8b9e'},
                    splitLine: {show: false},
                },
                {
                    type: 'category',
                    data: dates,
                    gridIndex: 1,
                    axisLine: {lineStyle: {color: '#263244'}},
                    axisTick: {show: false},
                    axisLabel: {show: false},
                    splitLine: {show: false},
                },
            ],
            yAxis: [
                {
                    scale: true,
                    splitLine: {lineStyle: {color: '#1a2432'}},
                    axisLabel: {color: '#7d8b9e', formatter: (value) => Number(value).toFixed(2)},
                },
                {
                    gridIndex: 1,
                    splitLine: {show: false},
                    axisLabel: {show: false},
                },
            ],
            dataZoom: [
                {type: 'inside', xAxisIndex: [0, 1], start: zoomStart, end: 100},
                {
                    type: 'slider',
                    xAxisIndex: [0, 1],
                    start: zoomStart,
                    end: 100,
                    bottom: 4,
                    height: 14,
                    borderColor: '#263244',
                    backgroundColor: '#0e141d',
                    fillerColor: 'rgba(240, 185, 11, 0.12)',
                    handleStyle: {color: '#f0b90b'},
                    textStyle: {color: '#7d8b9e', fontSize: 10},
                },
            ],
            series: [
                {
                    name: 'K线',
                    type: 'candlestick',
                    data: candles,
                    itemStyle: {
                        color: UP,
                        color0: DOWN,
                        borderColor: UP,
                        borderColor0: DOWN,
                    },
                },
                {
                    name: 'MA5',
                    type: 'line',
                    data: movingAverage(5),
                    symbol: 'none',
                    lineStyle: {width: 1, color: '#f0b90b'},
                },
                {
                    name: 'MA10',
                    type: 'line',
                    data: movingAverage(10),
                    symbol: 'none',
                    lineStyle: {width: 1, color: '#4aa3ff'},
                },
                {
                    name: 'MA20',
                    type: 'line',
                    data: movingAverage(20),
                    symbol: 'none',
                    lineStyle: {width: 1, color: '#c084fc'},
                },
                {
                    name: '成交量',
                    type: 'bar',
                    xAxisIndex: 1,
                    yAxisIndex: 1,
                    barMaxWidth: 5,
                    data: volumes,
                },
            ],
        });
    }

    function switchView(view, updateHash = true) {
        state.view = view;
        const onRisk = view === 'risk';
        document.querySelectorAll('#mainNav button').forEach((button) => {
            button.classList.toggle('active', button.dataset.view === view);
        });
        $('riskPage').hidden = !onRisk;
        $('indexBar').hidden = onRisk;
        document.querySelector('main.layout').hidden = onRisk;
        hideSuggest();
        if (updateHash) {
            history.replaceState(null, '', onRisk ? '#risk' : (state.current ? '#' + state.current : '#'));
        }
        if (!onRisk && state.chart) {
            requestAnimationFrame(() => state.chart.resize());
        }
        if (onRisk) {
            calculateAll();
        }
    }

    function bindRiskTools() {
        [
            'calcCapital', 'calcRisk', 'calcEntry', 'calcStop',
            'drawdownPeak', 'drawdownNow',
            'holdCost', 'holdNow', 'holdShares',
            'riskCapital', 'riskRisk',
        ].forEach((id) => $(id).addEventListener('input', calculateAll));
        $('riskStopMode').addEventListener('change', calculateAll);

        $('calcModeTabs').addEventListener('click', (event) => {
            const button = event.target.closest('button[data-mode]');
            if (button) {
                setCalcMode(button.dataset.mode);
            }
        });

        bindRiskStockSearch();
        calculateAll();
    }

    function setCalcMode(mode) {
        state.calcMode = mode;
        document.querySelectorAll('#calcModeTabs button').forEach((button) => {
            button.classList.toggle('active', button.dataset.mode === mode);
        });
        $('stockModePanel').hidden = mode !== 'stock';
        $('fundModePanel').hidden = mode !== 'fund';
    }

    function bindRiskStockSearch() {
        const input = $('riskStockInput');
        input.addEventListener('input', () => {
            clearTimeout(state.riskStockTimer);
            const query = input.value.trim();
            if (!query) {
                hideRiskSuggest();
                return;
            }
            state.riskStockTimer = setTimeout(() => runRiskSearch(query), 220);
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && state.riskSuggestions.length) {
                chooseRiskStock(state.riskSuggestions[0]);
            } else if (event.key === 'Escape') {
                hideRiskSuggest();
            }
        });
        document.addEventListener('click', (event) => {
            if (!$('riskStockInput').closest('.stock-search').contains(event.target)) {
                hideRiskSuggest();
            }
        });
    }

    async function runRiskSearch(query) {
        try {
            const items = await api('/api/stocks/search?q=' + encodeURIComponent(query));
            state.riskSuggestions = items;
            renderRiskSuggest(items);
        } catch (error) {
            hideRiskSuggest();
        }
    }

    function renderRiskSuggest(items) {
        const box = $('riskSuggest');
        box.innerHTML = '';
        if (!items.length) {
            box.append(el('div', 'suggest-empty', '未找到匹配的股票'));
            box.hidden = false;
            return;
        }
        items.slice(0, 10).forEach((item) => {
            const row = el('div', 'suggest-item');
            row.append(el('span', 'name', item.name), el('span', 'code', item.symbol.toUpperCase()));
            row.addEventListener('click', () => chooseRiskStock(item));
            box.append(row);
        });
        box.hidden = false;
    }

    function hideRiskSuggest() {
        $('riskSuggest').hidden = true;
        state.riskSuggestions = [];
    }

    function chooseRiskStock(item) {
        $('riskStockInput').value = '';
        hideRiskSuggest();
        const selected = $('riskStockSelected');
        selected.classList.remove('active');
        selected.textContent = '加载行情中…';

        const symbol = item.symbol;
        Promise.all([
            api('/api/stocks/' + symbol + '/quote'),
            api('/api/stocks/' + symbol + '/kline?limit=60'),
        ]).then(([quote, kline]) => {
            state.riskStock = {symbol, quote, kline};
            renderRiskSelected(quote);
            calcStockStop();
        }).catch((error) => {
            state.riskStock = null;
            selected.textContent = '加载失败，请重试';
            toast(error.message);
        });
    }

    function renderRiskSelected(quote) {
        const box = $('riskStockSelected');
        box.innerHTML = '';
        box.classList.add('active');
        box.append(
            el('span', 'ss-name', quote.name),
            el('span', 'ss-meta',
                quote.symbol.toUpperCase() + ' · ' + fmtNum(quote.price) + '  ' + signed(quote.changePercent) + '%')
        );
    }

    function calcStockStop() {
        const box = $('stockStopResult');
        const stock = state.riskStock;
        if (!stock || !stock.quote) {
            box.innerHTML = '<div class="result-tip">请先在上方选择一只股票，系统会按当前价计算建议止损位与应亏金额。</div>';
            return;
        }

        const price = stock.quote.price;
        const capital = readNumber('riskCapital');
        const riskPct = readNumber('riskRisk');
        if (!Number.isFinite(price) || price <= 0) {
            box.innerHTML = '<div class="result-tip warn">当前没有有效行情价，请稍后重试。</div>';
            return;
        }
        if (capital === null || riskPct === null || capital <= 0 || riskPct <= 0) {
            box.innerHTML = '<div class="result-tip warn">请输入有效的总资金与单笔风险比例。</div>';
            return;
        }

        const stop = resolveStopPrice($('riskStopMode').value, price, stock.kline || []);
        if (!stop) {
            box.innerHTML = '<div class="result-tip warn">该股票的历史K线数据不足，无法计算所选技术止损位。</div>';
            return;
        }
        if (!(stop.price > 0) || stop.price >= price) {
            box.innerHTML = '<div class="result-tip warn">所选止损位（' + stop.label + ' '
                + fmtNum(stop.price) + '）不低于现价 ' + fmtNum(price) + '，不构成有效止损，请更换止损方式。</div>';
            return;
        }

        const riskBudget = capital * riskPct / 100;
        const riskPerShare = price - stop.price;
        const stopPct = (riskPerShare / price) * 100;
        const riskShares = Math.floor(riskBudget / riskPerShare / 100) * 100;
        const capShares = Math.floor((capital * 0.2) / price / 100) * 100;
        const shares = Math.min(riskShares, capShares);
        const positionCapped = riskShares > capShares;

        if (shares < 100) {
            box.innerHTML = '<div class="result-hero"><span>建议止损价</span><strong>' + fmtNum(stop.price)
                + '</strong><em>距现价 -' + stopPct.toFixed(2) + '%</em></div>'
                + '<div class="result-tip warn">按该止损位，风险预算（或 20% 个股仓位上限）不足以买入 1 手（100 股）。可提高总资金、放宽风险比例或收紧止损位。</div>';
            return;
        }

        const positionAmount = shares * price;
        const positionPct = (positionAmount / capital) * 100;
        const actualRisk = shares * riskPerShare;
        const actualRiskPct = (actualRisk / capital) * 100;

        const ma5 = movingAverageOf(stock.kline, 5);
        const ma10 = movingAverageOf(stock.kline, 10);
        const ma20 = movingAverageOf(stock.kline, 20);
        const low20 = lowestOf(stock.kline, 20);
        const refs = [];
        if (ma5 !== null) refs.push('MA5 ' + ma5.toFixed(2));
        if (ma10 !== null) refs.push('MA10 ' + ma10.toFixed(2));
        if (ma20 !== null) refs.push('MA20 ' + ma20.toFixed(2));
        if (low20 !== null) refs.push('20日低点 ' + low20.toFixed(2));
        const techLine = refs.length ? '<div class="tech-ref">技术参考：' + refs.join(' · ') + '</div>' : '';

        const tips = [];
        if (riskPct > 2) {
            tips.push('单笔风险超过 2% 硬上限，建议降至 1%-2%。');
        }
        if (positionCapped) {
            tips.push('已按单只个股 20% 仓位上限下调买入股数。');
        }
        const tipHtml = tips.length
            ? '<div class="result-tip warn">' + tips.join('<br>') + '</div>'
            : '<div class="result-tip ok">止损价已按所选规则生成，入场价按当前价计算，触发后应无条件执行。</div>';

        box.innerHTML = `
            <div class="result-hero">
                <span>建议止损价（入场价按当前价 ${fmtNum(price)} 计算）</span>
                <strong>${fmtNum(stop.price)}</strong>
                <em>距现价 -${stopPct.toFixed(2)}% · 触发止损应亏 ${money(actualRisk)}（占总资金 ${actualRiskPct.toFixed(2)}%）</em>
            </div>
            <div class="result-grid">
                <div><span>止损方式</span><b>${stop.label}</b></div>
                <div><span>单笔风险预算</span><b>${money(riskBudget)}</b></div>
                <div><span>建议买入</span><b>${shares.toLocaleString()} 股（${shares / 100} 手）</b></div>
                <div><span>买入金额</span><b>${money(positionAmount)}</b></div>
                <div><span>仓位占比</span><b>${positionPct.toFixed(2)}%</b></div>
                <div><span>止损应亏金额</span><b>${money(actualRisk)}</b></div>
                <div><span>+10% 止盈价</span><b>${(price * 1.1).toFixed(2)}（减 1/3）</b></div>
                <div><span>+20% 止盈价</span><b>${(price * 1.2).toFixed(2)}（再减 1/3）</b></div>
            </div>
            ${techLine}
            ${tipHtml}`;
    }

    function resolveStopPrice(mode, price, kline) {
        if (mode === 'pct5') {
            return {price: price * 0.95, label: '幅度止损 5%'};
        }
        if (mode === 'pct8') {
            return {price: price * 0.92, label: '幅度止损 8%'};
        }
        if (mode === 'ma5' || mode === 'ma10' || mode === 'ma20') {
            const days = Number(mode.substring(2));
            const value = movingAverageOf(kline, days);
            return value === null ? null : {price: value, label: 'MA' + days};
        }
        if (mode === 'low20') {
            const value = lowestOf(kline, 20);
            return value === null ? null : {price: value, label: '20日最低价'};
        }
        return null;
    }

    function movingAverageOf(kline, days) {
        if (!kline || kline.length < days) {
            return null;
        }
        const slice = kline.slice(-days);
        return slice.reduce((sum, row) => sum + row.close, 0) / days;
    }

    function lowestOf(kline, days) {
        if (!kline || kline.length < days) {
            return null;
        }
        return Math.min(...kline.slice(-days).map((row) => row.low));
    }

    function calculateAll() {
        calcPosition();
        calcDrawdown();
        calcHolding();
        calcStockStop();
    }

    function calcPosition() {
        const box = $('positionResult');
        const capital = readNumber('calcCapital');
        const riskPct = readNumber('calcRisk');
        const entry = readNumber('calcEntry');
        const stop = readNumber('calcStop');
        if (capital === null || riskPct === null || entry === null || stop === null
            || capital <= 0 || riskPct <= 0 || entry <= 0 || stop <= 0) {
            box.innerHTML = '<div class="result-tip warn">请输入有效的总资金、单笔风险比例、入场价与止损价。</div>';
            return;
        }
        if (stop >= entry) {
            box.innerHTML = '<div class="result-tip warn">止损价必须低于入场价，否则不构成止损位。</div>';
            return;
        }

        const riskBudget = capital * riskPct / 100;
        const riskPerShare = entry - stop;
        const stopPct = (riskPerShare / entry) * 100;
        const riskShares = Math.floor(riskBudget / riskPerShare / 100) * 100;
        const capShares = Math.floor((capital * 0.2) / entry / 100) * 100;
        const shares = Math.min(riskShares, capShares);
        const positionCapped = riskShares > capShares;

        if (shares < 100) {
            box.innerHTML = '<div class="result-hero"><span>单笔最大可亏金额</span><strong>' + money(riskBudget)
                + '</strong><em>总资金的 ' + riskPct.toFixed(2) + '%</em></div>'
                + '<div class="result-tip warn">按当前止损间距，风险预算（或 20% 个股仓位上限）不足以买入 1 手（100 股）。可提高总资金、放宽风险比例或收紧止损价。</div>';
            return;
        }

        const positionAmount = shares * entry;
        const positionPct = (positionAmount / capital) * 100;
        const actualRisk = shares * riskPerShare;
        const actualRiskPct = (actualRisk / capital) * 100;

        const tips = [];
        if (riskPct > 2) {
            tips.push('单笔风险超过 2% 硬上限，建议降至 1%-2%。');
        }
        if (positionCapped) {
            tips.push('已按单只个股 20% 仓位上限下调买入股数（原风险预算可买 ' + riskShares.toLocaleString() + ' 股）。');
        }
        const tipHtml = tips.length
            ? '<div class="result-tip warn">' + tips.join('<br>') + '</div>'
            : '<div class="result-tip ok">仓位同时满足单笔风险不超过 ' + riskPct.toFixed(1) + '% 与个股仓位不超过 20% 的约束。</div>';

        box.innerHTML = `
            <div class="result-hero">
                <span>触发止损时预计亏损</span>
                <strong>${money(actualRisk)}</strong>
                <em>占总资金 ${actualRiskPct.toFixed(2)}% · 止损幅度 ${stopPct.toFixed(2)}%</em>
            </div>
            <div class="result-grid">
                <div><span>建议买入</span><b>${shares.toLocaleString()} 股（${shares / 100} 手）</b></div>
                <div><span>买入金额</span><b>${money(positionAmount)}</b></div>
                <div><span>仓位占比</span><b>${positionPct.toFixed(2)}%</b></div>
                <div><span>单笔风险预算</span><b>${money(riskBudget)}</b></div>
                <div><span>+10% 止盈价</span><b>${(entry * 1.1).toFixed(2)}（减 1/3）</b></div>
                <div><span>+20% 止盈价</span><b>${(entry * 1.2).toFixed(2)}（再减 1/3）</b></div>
            </div>
            ${tipHtml}`;
    }

    function calcDrawdown() {
        const box = $('drawdownResult');
        const peak = readNumber('drawdownPeak');
        const now = readNumber('drawdownNow');
        if (peak === null || now === null || peak <= 0 || now < 0) {
            box.innerHTML = '<div class="result-tip warn">请输入有效的账户峰值与当前权益。</div>';
            return;
        }

        const drawdownAmount = Math.max(0, peak - now);
        const drawdownPct = (drawdownAmount / peak) * 100;
        let tier;
        let capPct;
        let advice;
        if (drawdownPct >= 15) {
            tier = '强制空仓';
            capPct = 0;
            advice = '清仓并停止交易，复盘后再入场';
        } else if (drawdownPct >= 10) {
            tier = '降至 20% 以下';
            capPct = 20;
            advice = '大幅降低仓位，只保留最强逻辑标的';
        } else if (drawdownPct >= 5) {
            tier = '仓位减半';
            capPct = 50;
            advice = '总仓位降至一半以下，收紧个股止损';
        } else {
            tier = '正常区间';
            capPct = 100;
            advice = '未触发联动降仓线，维持既定仓位计划';
        }
        const positionCap = (now * capPct) / 100;

        box.innerHTML = `
            <div class="result-hero">
                <span>当前账户回撤</span>
                <strong class="${capPct < 100 ? 'danger' : 'safe'}">${drawdownPct.toFixed(2)}%</strong>
                <em>回撤金额 ${money(drawdownAmount)}</em>
            </div>
            <div class="result-grid">
                <div><span>风控档位</span><b>${tier}</b></div>
                <div><span>建议总仓位上限</span><b>${capPct}%</b></div>
                <div><span>建议持仓市值上限</span><b>${money(positionCap)}</b></div>
                <div><span>操作提示</span><b>${advice}</b></div>
            </div>
            <div class="result-tip ${capPct < 100 ? 'warn' : 'ok'}">${capPct < 100
                ? '已触发联动降仓规则，请立即按档位降低总仓位，而不是等待反弹。'
                : '回撤小于 5%，暂未触发强制降仓，但仍需严守单笔止损。'}</div>`;
    }

    function calcHolding() {
        const box = $('holdResult');
        const cost = readNumber('holdCost');
        const now = readNumber('holdNow');
        const shares = readNumber('holdShares');
        if (cost === null || now === null || shares === null || cost <= 0 || now <= 0 || shares <= 0) {
            box.innerHTML = '<div class="result-tip warn">请输入有效的持仓成本、当前价与持仓股数。</div>';
            return;
        }

        const pnl = (now - cost) * shares;
        const pnlPct = ((now - cost) / cost) * 100;
        const loss5 = cost * 0.05 * shares;
        const loss8 = cost * 0.08 * shares;
        let status;
        let advice;
        let tipClass;
        if (pnlPct <= -8) {
            status = '已触发 8% 硬止损线';
            advice = '无条件止损离场，严禁摊亏或装死';
            tipClass = 'warn';
        } else if (pnlPct <= -5) {
            status = '进入 5%-8% 止损区';
            advice = '结合技术位与买入逻辑，执行止损';
            tipClass = 'warn';
        } else if (pnlPct < 0) {
            status = '小幅浮亏，未触发止损';
            advice = '检查是否跌破关键支撑，严守止损价';
            tipClass = '';
        } else {
            status = '浮盈中';
            advice = '可抬高止损，或按 +10%/+20% 分批止盈';
            tipClass = 'ok';
        }

        box.innerHTML = `
            <div class="result-hero">
                <span>当前浮动盈亏</span>
                <strong class="${pnl >= 0 ? 'up' : 'down'}">${money(pnl)}</strong>
                <em>${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%</em>
            </div>
            <div class="result-grid">
                <div><span>止损状态</span><b>${status}</b></div>
                <div><span>按 5% 止损亏损</span><b>${money(loss5)}</b></div>
                <div><span>按 8% 止损亏损</span><b>${money(loss8)}</b></div>
                <div><span>操作建议</span><b>${advice}</b></div>
            </div>
            <div class="result-tip ${tipClass}">${tipClass === 'ok'
                ? '浮盈阶段重点是保护利润：止损位只上移不下移。'
                : '止损金额为相对持仓成本的亏损，触发后按纪律一次性执行。'}</div>`;
    }

    function readNumber(id) {
        const raw = $(id).value.trim();
        if (raw === '') {
            return null;
        }
        const value = Number(raw);
        return Number.isFinite(value) ? value : null;
    }

    async function tick() {
        state.tick += 1;
        await Promise.all([loadOverview(true), loadWatchlist(true)]);
        if (!state.current) {
            return;
        }
        const symbol = state.current;
        try {
            const quote = await api('/api/stocks/' + symbol + '/quote');
            if (state.current === symbol) {
                state.currentQuote = quote;
                renderQuote(quote);
            }
        } catch (ignored) {
            // 自动刷新失败时静默
        }
        if (state.tick % 4 === 0) {
            loadChart(true);
        }
    }

    function normalizeSymbol(raw) {
        const value = String(raw || '').trim().toLowerCase();
        if (/^(sh|sz|bj)\d{6}$/.test(value)) {
            return value;
        }
        if (/^\d{6}$/.test(value)) {
            const first = value.charAt(0);
            if (first === '6') {
                return 'sh' + value;
            }
            if (first === '0' || first === '3') {
                return 'sz' + value;
            }
            if (first === '4' || first === '8' || first === '9') {
                return 'bj' + value;
            }
        }
        return null;
    }

    function marketLabel(symbol) {
        if (symbol.startsWith('sh')) {
            return '上海';
        }
        if (symbol.startsWith('sz')) {
            return '深圳';
        }
        return '北京';
    }

    function trendClass(value) {
        if (value > 0) {
            return 'up';
        }
        if (value < 0) {
            return 'down';
        }
        return 'flat';
    }

    function fmtNum(value) {
        return Number.isFinite(value) ? Number(value).toFixed(2) : '--';
    }

    function signed(value) {
        if (!Number.isFinite(value)) {
            return '--';
        }
        return (value > 0 ? '+' : '') + Number(value).toFixed(2);
    }

    function fmtVolume(value) {
        if (!Number.isFinite(value)) {
            return '--';
        }
        if (value >= 1e8) {
            return (value / 1e8).toFixed(2) + '亿';
        }
        if (value >= 1e4) {
            return (value / 1e4).toFixed(2) + '万';
        }
        return String(value);
    }

    function fmtAmount(value) {
        if (!Number.isFinite(value) || value <= 0) {
            return '--';
        }
        if (value >= 1e8) {
            return (value / 1e8).toFixed(2) + '亿';
        }
        if (value >= 1e4) {
            return (value / 1e4).toFixed(2) + '万';
        }
        return value.toFixed(0);
    }

    function fmtCap(value) {
        if (!Number.isFinite(value) || value <= 0) {
            return '--';
        }
        return value.toFixed(2) + '亿';
    }

    function money(value) {
        const number = Number(value);
        const sign = number < 0 ? '-' : '';
        return sign + '¥' + Math.abs(number).toLocaleString('zh-CN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        });
    }

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text !== undefined && text !== null) {
            node.textContent = String(text);
        }
        return node;
    }

    function toast(message) {
        const box = $('toast');
        box.textContent = message;
        box.hidden = false;
        clearTimeout(state.toastTimer);
        state.toastTimer = setTimeout(() => {
            box.hidden = true;
        }, 3200);
    }
})();
