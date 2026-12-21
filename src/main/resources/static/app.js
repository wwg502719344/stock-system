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
        // 持仓管理
        sideTab: 'watch',
        holdings: [],
        holdingMap: new Map(),
        hModalEditId: null,
        hModalStock: null,
        hModalStockTimer: null,
        hModalStockSuggestions: [],
        hModalKlineCache: new Map(),
        // 加仓/减仓调整
        adjustMode: 'add', // 'add' | 'reduce'
        adjustHolding: null,
        // 收益曲线
        profitChart: null,
        profitMode: 'pct',
        profitData: null,
        profitHoldingId: null,
        // 加仓记录
        adjustLog: null,
        adjustRiskPct: 1.0,
        totalCapital: 0,
        totalMarketValue: 0,
        capitalOverridden: { riskCapital: false, calcCapital: false },
        // 止损快照
        stopSnapshots: [],
    };

    const $ = (id) => document.getElementById(id);

    window.addEventListener('DOMContentLoaded', init);

    function init() {
        bindEvents();
        bindRiskTools();
        bindSideTabs();
        bindHoldingModal();
        bindAdjustModal();
        loadOverview();
        loadWatchlist();
        loadHoldings();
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
            if (state.profitChart) {
                state.profitChart.resize();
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
        state.current = symbol;
        if (updateHash) {
            history.replaceState(null, '', '#' + symbol);
        }
        hideSuggest();
        highlightWatch();

        if (state.view === 'risk') {
            linkRiskStock(symbol);
            return;
        }

        $('emptyState').hidden = true;
        $('stockView').hidden = false;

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
        $('detailPanel').hidden = onRisk;
        $('indexBar').hidden = onRisk;
        hideSuggest();
        if (updateHash) {
            history.replaceState(null, '', onRisk ? '#risk' : (state.current ? '#' + state.current : '#'));
        }
        if (!onRisk && state.chart) {
            requestAnimationFrame(() => state.chart.resize());
        }
        if (onRisk) {
            calculateAll();
            // 如果有持仓但还没选股票，自动选第一个
            if (!state.current && state.holdings && state.holdings.length) {
                state.current = state.holdings[0].symbol;
            }
            if (state.current) {
                linkRiskStock(state.current);
            }
            // 确保收益曲线在视图可见后 resize
            requestAnimationFrame(() => {
                if (state.profitChart) state.profitChart.resize();
            });
        }
    }

    function syncRiskFormLayout() {
        const mode = $('riskStopMode').value;
        const isBudget = mode === 'riskBudget';
        const isPeak = mode === 'peakControl';
        const isRR = mode === 'riskReward';
        $('riskHoldingLabel').hidden = !isBudget;
        $('peakRetraceLabel').hidden = !isPeak;
        $('rrCostLabel').hidden = !isRR;
        $('rrMaxLossLabel').hidden = !isRR;
        $('rrRatioLabel').hidden = !isRR;
        $('riskCapital').closest('label').hidden = isPeak || isRR;
        $('riskRisk').closest('label').hidden = isPeak || isRR;
        const form = $('riskForm');
        form.classList.toggle('calc-form-4', isBudget || isRR);
        form.classList.toggle('calc-form-3', !isBudget && !isRR);
    }

    function bindRiskTools() {
        [
            'calcRisk', 'calcEntry', 'calcStop',
            'drawdownPeak', 'drawdownNow',
            'holdCost', 'holdNow', 'holdShares',
            'riskRisk', 'riskHolding', 'peakRetrace',
            'rrCost', 'rrMaxLoss', 'rrRatio',
        ].forEach((id) => $(id).addEventListener('input', calculateAll));

        // 总资金输入框：一旦用户手动输入，就不再跟随总市值自动同步
        ['riskCapital', 'calcCapital'].forEach((id) => {
            $(id).addEventListener('input', () => {
                state.capitalOverridden[id] = true;
                calculateAll();
            });
            // 右键菜单提供「恢复跟随总市值」选项（用简单的 focus + Ctrl+点击重置）
            // 这里改用双击重置更友好
            $(id).addEventListener('dblclick', () => {
                state.capitalOverridden[id] = false;
                syncCapitalFromMarketValue();
                calculateAll();
            });
        });
        $('riskStopMode').addEventListener('change', () => {
            syncRiskFormLayout();
            calculateAll();
        });
        syncRiskFormLayout();

        // 收益曲线模式切换
        $('profitModeTabs').addEventListener('click', (event) => {
            const btn = event.target.closest('button[data-profit-mode]');
            if (!btn) return;
            state.profitMode = btn.dataset.profitMode;
            [...$('profitModeTabs').children].forEach((item) => {
                item.classList.toggle('active', item === btn);
            });
            if (state.profitData) {
                drawProfitChart(state.profitData);
                renderProfitSummary(state.profitData);
            }
        });

        // 加仓记录 · 单笔风险比例 / 总资金变化时重算止损建议价
        $('adjustRiskPct').addEventListener('input', () => {
            state.adjustRiskPct = parseFloat($('adjustRiskPct').value) || 1.0;
            if (state.adjustLog) {
                renderAdjustTable(state.adjustLog);
            }
        });
        $('adjustTotalCapital').addEventListener('input', () => {
            state.totalCapital = parseFloat($('adjustTotalCapital').value) || 0;
            if (state.adjustLog) {
                renderAdjustTable(state.adjustLog);
            }
        });

        calculateAll();
    }

    function setCalcMode(mode) {
        state.calcMode = mode;
        $('stockModePanel').hidden = mode !== 'stock';
        $('fundModePanel').hidden = mode !== 'fund';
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
        linkRiskStock(item.symbol);
    }

    function linkRiskStock(symbol) {
        const selected = $('riskStockSelected');
        selected.classList.remove('active');
        selected.textContent = '加载行情中…';

        Promise.all([
            api('/api/stocks/' + symbol + '/quote'),
            api('/api/stocks/' + symbol + '/kline?limit=60'),
        ]).then(([quote, kline]) => {
            state.riskStock = {symbol, quote, kline};
            renderRiskSelected(quote);
            // 盈亏比控制的买入成本价默认跟随当期股价
            $('rrCost').value = quote.price ? Number(quote.price).toFixed(2) : 10.00;
            calcStockStop();
            renderAllStops();

            // 联动持仓止损检查：如果有该股票持仓，自动填成本/现价/股数
            const holding = (state.holdings || []).find((h) => h.symbol === symbol);
            if (holding) {
                $('holdCost').value = holding.cost || 10;
                $('holdNow').value = quote.price || 0;
                $('holdShares').value = holding.shares || 100;
                // 总仓风险控制的持仓股数默认填当前持股数
                if (holding.shares) $('riskHolding').value = holding.shares;
                // 加载收益曲线
                loadProfitCurve(holding.id);
                // 加载加仓记录
                loadAdjustments(holding.id);
                // 加载已入库的止损快照
                loadStopSnapshots(holding.id);
            } else {
                $('holdNow').value = quote.price || 0;
                clearProfitChart();
                clearAdjustTable();
            }
            calcHolding();
        }).catch((error) => {
            state.riskStock = null;
            selected.textContent = '加载失败，请重试';
            toast(error.message);
            clearProfitChart();
            clearAdjustTable();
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
        const mode = $('riskStopMode').value;
        if (!Number.isFinite(price) || price <= 0) {
            box.innerHTML = '<div class="result-tip warn">当前没有有效行情价，请稍后重试。</div>';
            return;
        }

        // ===== peakControl 模式：最高盈利控制 =====
        if (mode === 'peakControl') {
            const retracePct = readNumber('peakRetrace');
            if (retracePct === null || retracePct <= 0 || retracePct >= 100) {
                box.innerHTML = '<div class="result-tip warn">请输入有效的回撤百分比（1-99%）。</div>';
                return;
            }
            // 从收益曲线里取持仓以来的最高收益率
            const profitData = state.profitData;
            const holding = (state.holdings || []).find((h) => h.symbol === stock.symbol);
            if (!profitData || !profitData.pnlPcts || profitData.pnlPcts.length < 2 || !holding) {
                box.innerHTML = '<div class="result-tip warn">请先选中你的持仓股票，系统才能从收益曲线计算历史最高收益率。</div>';
                return;
            }
            const peakPct = Math.max(...profitData.pnlPcts);
            if (!peakPct || peakPct <= 0) {
                box.innerHTML = '<div class="result-tip warn">当前还没有盈利高点，无法设置盈利回撤控制。</div>';
                return;
            }
            const costDouble = Number(holding.cost || 0);
            const shares = Number(holding.shares || 0);
            // 历史峰值价 = 成本价 × (1 + 最高收益率)
            const peakClose = costDouble * (1 + peakPct / 100);
            // 止盈价 = 峰值价 × (1 - 回撤%) —— 按价格回撤计算
            const stopPrice = peakClose * (1 - retracePct / 100);
            const stopPct = (stopPrice - costDouble) / costDouble * 100;
            const maxProfitPerShare = peakClose - costDouble;
            const currentPct = profitData.pnlPcts[profitData.pnlPcts.length - 1];
            const currentPrice = costDouble * (1 + currentPct / 100);
            // 当前价距峰值已回撤多少 %
            const dropFromPeakPct = (peakClose - currentPrice) / peakClose * 100;
            const aboveStop = currentPrice >= stopPrice;

            box.innerHTML = `
                <div class="result-hero">
                    <span>建议止盈价（峰值 ${fmtNum(peakClose)} 回撤 ${retracePct}%）</span>
                    <strong>${fmtNum(stopPrice)}</strong>
                    <em>收益率 ${stopPct.toFixed(2)}% · 距当前 ${(currentPrice - stopPrice >= 0 ? '+' : '')}${((currentPrice - stopPrice) / currentPrice * 100).toFixed(2)}%</em>
                </div>
                <div class="result-grid">
                    <div><span>控制方式</span><b>峰值回撤 ${retracePct}%</b></div>
                    <div><span>历史峰值价</span><b>${fmtNum(peakClose)}</b></div>
                    <div><span>历史最高盈利</span><b>¥${money(maxProfitPerShare * shares)}</b></div>
                    <div><span>峰值收益率</span><b>${peakPct.toFixed(2)}%</b></div>
                    <div><span>当前价</span><b>${fmtNum(currentPrice)}</b></div>
                    <div><span>当前收益率</span><b class="${currentPct >= 0 ? 'up' : 'down'}">${currentPct.toFixed(2)}%</b></div>
                    <div><span>距峰值已回撤</span><b>${dropFromPeakPct.toFixed(2)}%</b></div>
                    <div><span>止盈锁定利润</span><b>¥${money((stopPrice - costDouble) * shares)}</b></div>
                </div>
                <div class="result-tip ${aboveStop ? 'ok' : 'warn'}">
                    ${aboveStop
                        ? '当前价高于止盈线，建议继续持有；当价格从峰值 ' + fmtNum(peakClose) + ' 回撤 ' + retracePct + '% ，跌到 ' + fmtNum(stopPrice) + ' 时，应止盈锁定利润。'
                        : '当前价已跌破止盈线，已从峰值回撤 ' + dropFromPeakPct.toFixed(2) + '%，建议立即止盈保住部分利润。'}
                </div>`;
            return;
        }

        // ===== riskReward 模式：盈亏比控制 =====
        if (mode === 'riskReward') {
            const cost = readNumber('rrCost');
            const maxLoss = readNumber('rrMaxLoss');
            const rrRatio = readNumber('rrRatio');
            if (cost === null || cost <= 0) {
                box.innerHTML = '<div class="result-tip warn">请输入有效的买入成本价。</div>';
                return;
            }
            if (maxLoss === null || maxLoss <= 0 || maxLoss >= 100) {
                box.innerHTML = '<div class="result-tip warn">请输入有效的最大亏损比例（0-100%）。</div>';
                return;
            }
            if (rrRatio === null || rrRatio <= 0) {
                box.innerHTML = '<div class="result-tip warn">请输入有效的盈亏比例。</div>';
                return;
            }

            // 止损价 = 成本价 × (1 - 最大亏损比例%)
            const stopPrice = cost * (1 - maxLoss / 100);
            // 每单位风险 = 成本价 - 止损价
            const riskPerShare = cost - stopPrice;
            // 止盈价 = 成本价 + 风险 × 盈亏比
            const targetPrice = cost + riskPerShare * rrRatio;

            const stopPct = (stopPrice - cost) / cost * 100;
            const targetPct = (targetPrice - cost) / cost * 100;
            const currentStopDist = (price - stopPrice) / price * 100;
            const currentTargetDist = (targetPrice - price) / price * 100;
            const actualRR = riskPerShare > 0 ? (targetPrice - cost) / riskPerShare : 0;

            // 建议买入股数（按风险预算反推）
            const capital2 = readNumber('riskCapital') || 100000;
            const riskPct2 = readNumber('riskRisk') || 1;
            const riskBudget2 = capital2 * riskPct2 / 100;
            let shares2 = 100;
            if (riskPerShare > 0 && riskBudget2 > 0) {
                const riskShares = Math.floor(riskBudget2 / riskPerShare / 100) * 100;
                const capShares = Math.floor((capital2 * 0.2) / price / 100) * 100;
                shares2 = Math.max(100, Math.min(riskShares, capShares));
            } else {
                shares2 = Math.floor(price > 0 ? (capital2 * 0.2) / price / 100 : 1) * 100 || 100;
            }
            const positionAmount = shares2 * price;
            const positionPct = (positionAmount / capital2) * 100;
            const maxLossAmount = shares2 * riskPerShare;
            const maxProfitAmount = shares2 * (targetPrice - cost);
            const currentProfitLoss = (price - cost) * shares2;

            // 现价相对于成本价的位置
            const aboveCost = price >= cost;
            const aboveTarget = price >= targetPrice;
            const belowStop = price <= stopPrice;

            let tipText;
            if (belowStop) {
                tipText = '当前价已跌破止损线 ' + fmtNum(stopPrice) + '，实际亏损 ' + fmtNum(price - cost) + ' 元/股，应无条件止损离场。';
            } else if (aboveTarget) {
                tipText = '当前价已达到止盈目标 ' + fmtNum(targetPrice) + '，实际盈利 ' + fmtNum(price - cost) + ' 元/股，建议分批止盈锁定利润。';
            } else if (aboveCost) {
                tipText = '当前价已高于成本，浮盈 ' + fmtNum(price - cost) + ' 元/股；止损 ' + fmtNum(stopPrice) + '（-' + Math.abs(stopPct).toFixed(2) + '%），止盈 ' + fmtNum(targetPrice) + '（+' + targetPct.toFixed(2) + '%），盈亏比 ' + actualRR.toFixed(1) + ':1，建议继续持有到目标价或止损。';
            } else {
                tipText = '当前价低于成本，浮亏 ' + fmtNum(cost - price) + ' 元/股；止损 ' + fmtNum(stopPrice) + '（-' + Math.abs(stopPct).toFixed(2) + '%），止盈 ' + fmtNum(targetPrice) + '（+' + targetPct.toFixed(2) + '%），盈亏比 ' + actualRR.toFixed(1) + ':1，注意严格执行止损纪律。';
            }

            const tipClass = belowStop ? 'warn' : 'ok';

            box.innerHTML = `
                <div class="result-hero result-hero-rr">
                    <span>止盈止损（盈亏比 ${actualRR.toFixed(1)}:1）</span>
                    <div class="rr-hero-row">
                        <div class="rr-hero-item">
                            <strong>${fmtNum(stopPrice)}</strong>
                            <em>止损 ${stopPct.toFixed(2)}%</em>
                        </div>
                        <div class="rr-hero-sep">↔</div>
                        <div class="rr-hero-item">
                            <strong>${fmtNum(targetPrice)}</strong>
                            <em>止盈 +${targetPct.toFixed(2)}%</em>
                        </div>
                    </div>
                </div>
                <div class="result-grid">
                    <div><span>控制方式</span><b>盈亏比 ${rrRatio}:1</b></div>
                    <div><span>买入成本价</span><b>${fmtNum(cost)}</b></div>
                    <div><span>最大亏损</span><b style="color:#ff4d4f">${Math.abs(stopPct).toFixed(2)}%（${fmtNum(riskPerShare)} 元/股）</b></div>
                    <div><span>目标盈利</span><b style="color:#00d68f">${targetPct.toFixed(2)}%（${fmtNum(targetPrice - cost)} 元/股）</b></div>
                    <div><span>当前价</span><b>${fmtNum(price)}</b></div>
                    <div><span>盈亏状态</span><b class="${aboveCost ? 'up' : 'down'}">${aboveCost ? '+' : ''}${currentProfitLoss >= 0 ? fmtNum(currentProfitLoss) : fmtNum(currentProfitLoss)}（${aboveCost ? '盈利' : '亏损'}）</b></div>
                    <div><span>建议买入</span><b>${shares2.toLocaleString()} 股（${shares2 / 100} 手）</b></div>
                    <div><span>买入金额</span><b>${money(positionAmount)}</b></div>
                    <div><span>仓位占比</span><b>${positionPct.toFixed(2)}%</b></div>
                    <div><span>最大亏损金额</span><b style="color:#ff4d4f">${money(maxLossAmount)}</b></div>
                    <div><span>目标盈利金额</span><b style="color:#00d68f">${money(maxProfitAmount)}</b></div>
                    <div><span>距止损 / 距止盈</span><b>-${currentStopDist.toFixed(2)}% / +${currentTargetDist.toFixed(2)}%</b></div>
                </div>
                <div class="result-tip ${tipClass}">${tipText}</div>`;
            return;
        }

        // ===== 以下为原有止损逻辑 =====
        const capital = readNumber('riskCapital');
        const riskPct = readNumber('riskRisk');
        if (capital === null || riskPct === null || capital <= 0 || riskPct <= 0) {
            box.innerHTML = '<div class="result-tip warn">请输入有效的总资金与单笔风险比例。</div>';
            return;
        }

        const riskBudget = capital * riskPct / 100;
        let userShares = null;
        if (mode === 'riskBudget') {
            userShares = readNumber('riskHolding');
            if (userShares === null || userShares <= 0) {
                box.innerHTML = '<div class="result-tip warn">请输入有效的持仓股数。</div>';
                return;
            }
        }

        const stop = resolveStopPrice(mode, price, stock.kline || [], riskBudget, userShares || 0, 0);
        if (!stop) {
            box.innerHTML = mode === 'riskBudget'
                ? '<div class="result-tip warn">请输入持仓股数，系统将按风险预算反推止损价。</div>'
                : '<div class="result-tip warn">该股票的历史K线数据不足，无法计算所选技术止损位。</div>';
            return;
        }
        if (!(stop.price > 0) || stop.price >= price) {
            box.innerHTML = '<div class="result-tip warn">所选止损位（' + stop.label + ' '
                + fmtNum(stop.price) + '）不低于现价 ' + fmtNum(price) + '，不构成有效止损，请更换止损方式。</div>';
            return;
        }

        const riskPerShare = price - stop.price;
        const stopPct = (riskPerShare / price) * 100;
        let shares;
        let riskShares, capShares, positionCapped = false;
        if (mode === 'riskBudget') {
            // 反推模式：用用户输入的持仓股数
            shares = Math.floor(userShares / 100) * 100;
            if (shares < 100) shares = 100;
            capShares = Math.floor((capital * 0.2) / price / 100) * 100;
            if (shares > capShares && capShares >= 100) {
                positionCapped = true;
                shares = capShares;
            }
        } else {
            riskShares = Math.floor(riskBudget / riskPerShare / 100) * 100;
            capShares = Math.floor((capital * 0.2) / price / 100) * 100;
            shares = Math.min(riskShares, capShares);
            positionCapped = riskShares > capShares;
        }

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

    // ===== 渲染每日止损快照表：只显示 实时/建仓/加仓 日期 =====
    function renderAllStops() {
        const wrap = $('allStopsWrap');
        const tbody = $('allStopsBody');
        const stock = state.riskStock;
        if (!stock || !stock.kline || stock.kline.length < 20) {
            wrap.hidden = true;
            return;
        }
        const kline = stock.kline;
        const capital = readNumber('riskCapital') || 100000;
        const riskPct = readNumber('riskRisk') || 1;
        const riskBudget = capital * riskPct / 100;
        const holding = (state.holdings || []).find((h) => h.symbol === stock.symbol);
        const retracePct = readNumber('peakRetrace') || 5;
        const rrMaxLoss = readNumber('rrMaxLoss') || 5;
        const rrRatio = readNumber('rrRatio') || 3;

        // ===== 总仓风险控制：与 resolveStopPrice('riskBudget') 完全同口径 =====
        const rawShares = readNumber('riskHolding');
        const userShares = (rawShares !== null && rawShares > 0) ? rawShares : (holding ? Number(holding.shares || 0) : 1000);
        let calcShares = Math.floor(userShares / 100) * 100;
        if (calcShares < 100) calcShares = 100;
        const riskPerShare = riskBudget / calcShares;

        // ===== 峰值回撤列：与 peakControl 模式同口径 =====
        let peakPctByDate = null; // 日期 -> 截至该日的历史最高收益率
        let holdingCost = 0;
        const profitData = state.profitData;
        if (holding && profitData && profitData.pnlPcts && profitData.pnlPcts.length >= 2) {
            holdingCost = Number(holding.cost || 0);
            peakPctByDate = new Map();
            let runningPeakPct = 0;
            for (let i = 0; i < profitData.dates.length; i++) {
                const date = profitData.dates[i];
                const pct = profitData.pnlPcts[i];
                if (pct > runningPeakPct) runningPeakPct = pct;
                peakPctByDate.set(date, runningPeakPct);
            }
        }

        // ===== 日期 -> K线索引 映射 =====
        const klineDateIdx = new Map();
        for (let i = 0; i < kline.length; i++) {
            const d = kline[i].date || kline[i].d || '';
            klineDateIdx.set(d, i);
        }
        // 找最近的 K 线索引（日期在 K 线区间内但不匹配时用）
        function findNearestKIdx(dateStr) {
            // 先精确匹配
            if (klineDateIdx.has(dateStr)) return klineDateIdx.get(dateStr);
            // 取 <= dateStr 的最后一天
            let lastIdx = 0;
            for (const [d, idx] of klineDateIdx) {
                if (d <= dateStr) lastIdx = idx;
                else break;
            }
            return lastIdx;
        }

        // ===== 收集要显示的日期 =====
        const rows = [];

        // 1. 今日（实时行情，排最前）
        const quotePrice = stock.quote ? stock.quote.price : 0;
        const today = new Date().toISOString().substring(0, 10);
        if (quotePrice > 0) {
            const lastKlineDate = kline[kline.length - 1].date || kline[kline.length - 1].d || '';
            const kIdx = lastKlineDate === today ? (kline.length - 1) : findNearestKIdx(today);
            rows.push({
                sortKey: '9999-12-31', label: today + ' 实时', tag: '实时',
                ...buildStopRow(kline, kIdx, quotePrice, peakPctByDate, holdingCost,
                    riskPerShare, calcShares, retracePct, today, rrMaxLoss, rrRatio)
            });
        }

        // 2. 建仓 + 加仓（skip reduce）
        const adjustLog = state.adjustLog;
        if (adjustLog && adjustLog.length > 0) {
            adjustLog.forEach((row) => {
                const t = row.tradeType;
                if (t !== 'open' && t !== 'add') return;
                const tradeDate = (row.tradeAt || '').substring(0, 10);
                if (!tradeDate) return;
                const kIdx = findNearestKIdx(tradeDate);
                const klineDay = kline[kIdx];
                const close = klineDay ? klineDay.close : Number(row.price);
                const tag = t === 'open' ? '建仓' : '加仓';
                rows.push({
                    sortKey: tradeDate, label: tradeDate + ' ' + tag, tag,
                    ...buildStopRow(kline, kIdx, close, peakPctByDate, holdingCost,
                        riskPerShare, calcShares, retracePct, tradeDate, rrMaxLoss, rrRatio)
                });
            });
        }

        // 按日期从近到远排序（字符串降序）
        rows.sort((a, b) => b.sortKey.localeCompare(a.sortKey));

        // ===== 合并 DB 中已保存的快照：DB 里的值是当时算的，优先使用 =====
        const savedMap = new Map(); // snapshotDate -> row
        for (const s of state.stopSnapshots || []) {
            savedMap.set(s.snapshotDate, s);
        }
        // 自动入库队列：建仓/加仓日期如果 DB 里还没有，就把当前算出的值存进去
        const pendingSave = [];
        for (const r of rows) {
            const saved = savedMap.get(r.date);
            if (saved) {
                // 用 DB 中保存的当时数值覆盖实时计算值（peakRetrace 每次实时算，因为依赖收益曲线历史峰值，需要精确到每一天）
                r.riskBudget  = saved.riskBudget  != null ? Number(saved.riskBudget)  : r.riskBudget;
                r.pct5        = saved.pct5        != null ? Number(saved.pct5)        : r.pct5;
                r.pct8        = saved.pct8        != null ? Number(saved.pct8)        : r.pct8;
                r.ma5         = saved.ma5         != null ? Number(saved.ma5)         : r.ma5;
                r.ma10        = saved.ma10        != null ? Number(saved.ma10)        : r.ma10;
                r.ma20        = saved.ma20        != null ? Number(saved.ma20)        : r.ma20;
                r.low20       = saved.low20       != null ? Number(saved.low20)       : r.low20;
                r.close       = saved.closePrice  != null ? Number(saved.closePrice)  : r.close;
                r.fromDb      = true;
            } else if (r.tag !== '实时') {
                // 建仓/加仓日期，DB 里还没存 → 加入待入库队列
                pendingSave.push(r);
            }
        }
        // 异步自动入库，不阻塞当前渲染
        // 取 holdingId 供保存按钮使用
        const holdingForOp = (state.holdings || []).find((h) => h.symbol === stock.symbol);
        const holdingId = holdingForOp ? holdingForOp.id : null;
        if (pendingSave.length > 0 && holdingId) {
            autoPersistStopSnapshots(holdingId, pendingSave, capital, riskPct, riskBudget, retracePct, calcShares);
        }

        let html = '';
        for (const r of rows) {
            const trigger = (stop) => stop !== null && stop !== undefined && r.close <= stop;
            const cls = (stop) => trigger(stop) ? 'cell-triggered' : '';
            const fmt = (v) => (v === null || v === undefined) ? '<span class="muted">—</span>' : fmtNum(v);
            // 标签样式
            const tagClass = r.tag === '实时' ? 'tag-realtime' : (r.tag === '建仓' ? 'tag-open' : 'tag-add');
            const dateHtml = `<span class="date-text">${r.date}</span><span class="type-tag ${tagClass}">${r.tag}</span>`;

            // 操作列：未入库显示方块"保存"按钮；已入库留空
            let opHtml = '';
            if (!r.fromDb) {
                const rowPayload = encodeURIComponent(JSON.stringify({date: r.date, tag: r.tag}));
                opHtml = `<button type="button" class="op-save" data-payload="${rowPayload}" data-hid="${holdingId || ''}" title="保存这一天的止损价快照">保存</button>`;
            }

            const rrCell = r.rrPair
                ? `<span style="color:#00d68f">${fmt(r.rrPair.stop)}</span> | <span style="color:#ff4d4f">${fmt(r.rrPair.target)}</span>`
                : '<span class="muted">—</span>';

            html += `<tr>
                <td class="date-cell">${dateHtml}</td>
                <td class="close-cell"><b>${fmtNum(r.close)}</b></td>
                <td class="${cls(r.peakRetrace)}">${fmt(r.peakRetrace)}</td>
                <td class="${cls(r.riskBudget)}">${fmt(r.riskBudget)}</td>
                <td class="${cls(r.pct5)}">${fmt(r.pct5)}</td>
                <td class="${cls(r.pct8)}">${fmt(r.pct8)}</td>
                <td class="${cls(r.ma5)}">${fmt(r.ma5)}</td>
                <td class="${cls(r.ma10)}">${fmt(r.ma10)}</td>
                <td class="${cls(r.ma20)}">${fmt(r.ma20)}</td>
                <td class="${cls(r.low20)}">${fmt(r.low20)}</td>
                <td class="${cls(r.rrPair ? r.rrPair.stop : null)}">${rrCell}</td>
                <td class="op-cell">${opHtml}</td>
            </tr>`;
        }
        tbody.innerHTML = html;
        wrap.hidden = false;

        // 绑定保存按钮事件（每行一个，事件委托到 tbody）
        tbody.querySelectorAll('button.op-save').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const hid = Number(btn.dataset.hid);
                const row = rows.find((x) => x.date === JSON.parse(decodeURIComponent(btn.dataset.payload)).date);
                if (!hid || !row) return;
                btn.disabled = true;
                btn.textContent = '保存中…';
                try {
                    await autoPersistStopSnapshots(hid, [row], capital, riskPct, riskBudget, retracePct, calcShares);
                    btn.textContent = '✓';
                    btn.classList.remove('op-save');
                    btn.classList.add('op-saved-inline');
                    btn.disabled = true;
                } catch (e) {
                    btn.textContent = '保存';
                    btn.disabled = false;
                    toast('保存失败');
                }
            });
        });
    }

    // 辅助函数：构造某一天的止损快照行
    function buildStopRow(kline, kIdx, close, peakPctByDate, holdingCost, riskPerShare, calcShares, retracePct, dateLabel, rrMaxLoss, rrRatio) {
        const sliceEnd = kIdx + 1;
        const slice = kline.slice(0, sliceEnd);
        const ma5 = slice.length >= 5 ? movingAverageOf(slice, 5) : null;
        const ma10 = slice.length >= 10 ? movingAverageOf(slice, 10) : null;
        const ma20 = slice.length >= 20 ? movingAverageOf(slice, 20) : null;
        const low20 = slice.length >= 20 ? lowestOf(slice, 20) : null;

        let peakRetracePrice = null;
        if (peakPctByDate !== null && holdingCost > 0) {
            // 精确匹配 dateLabel，找不到取最近的一天
            let peakPctAtDay = 0;
            if (peakPctByDate.has(dateLabel)) {
                peakPctAtDay = peakPctByDate.get(dateLabel) || 0;
            } else {
                // 取 <= dateLabel 的最后一天
                for (const [d, v] of peakPctByDate) {
                    if (d <= dateLabel) peakPctAtDay = v;
                    else break;
                }
            }
            const peakClose = holdingCost * (1 + peakPctAtDay / 100);
            peakRetracePrice = peakClose * (1 - retracePct / 100);
        }

        const riskBudgetPrice = close - riskPerShare;
        const pct5 = close * 0.95;
        const pct8 = close * 0.92;

        // 盈亏比列：按每行收盘价作为买入成本计算
        let rrPair = null;
        if (rrMaxLoss > 0 && rrRatio > 0) {
            const rrStop = close * (1 - rrMaxLoss / 100);
            const rrTarget = close + (close - rrStop) * rrRatio;
            rrPair = { stop: rrStop, target: rrTarget };
        }

        return {
            date: dateLabel,
            close,
            peakRetrace: peakRetracePrice,
            riskBudget: riskBudgetPrice,
            pct5, pct8,
            ma5, ma10, ma20, low20,
            rrPair,
        };
    }

    function resolveStopPrice(mode, price, kline, riskBudget, shares, retracePct) {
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
        if (mode === 'riskBudget') {
            if (!riskBudget || !shares || shares <= 0) return null;
            const riskPerShare = riskBudget / shares;
            return {price: price - riskPerShare, label: '总仓风险控制（按风险预算反推）'};
        }
        if (mode === 'peakControl') {
            if (!kline || kline.length < 5) return null;
            const peakHigh = Math.max(...kline.map(k => k.high));
            const peakLow = Math.min(...kline.map(k => k.low));
            const maxProfit = peakHigh - peakLow;
            if (!retracePct || retracePct <= 0) return null;
            // 止盈价 = 历史最高价 × (1 - 回撤%)
            const stopPrice = peakHigh * (1 - retracePct / 100);
            return {price: stopPrice, label: '峰值回撤（回撤' + retracePct + '%）', peakHigh, peakLow, maxProfit};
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
        renderAllStops();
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
        refreshHoldingQuotes(true);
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

    // ==================== 持仓管理 ====================

    function bindSideTabs() {
        document.querySelectorAll('.side-tabs button[data-side-tab]').forEach((btn) => {
            btn.addEventListener('click', () => {
                switchSideTab(btn.dataset.sideTab);
            });
        });
    }

    function switchSideTab(tab) {
        state.sideTab = tab;
        document.querySelectorAll('.side-tabs button').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.sideTab === tab);
        });
        $('sideTabWatch').hidden = tab !== 'watch';
        $('sideTabHolding').hidden = tab !== 'holding';
        if (tab === 'holding') {
            refreshHoldingQuotes();
        }
    }

    async function loadHoldings() {
        try {
            const list = await api('/api/holdings');
            state.holdings = list;
            state.holdingMap = new Map(list.map((h) => [h.id, h]));
            renderHoldings();
            refreshHoldingQuotes();
            // 自动联动：如果当前在 risk 视图且未选股票，选第一个持仓
            if (state.view === 'risk' && !state.current && list.length) {
                const first = list[0];
                state.current = first.symbol;
                linkRiskStock(first.symbol);
            }
        } catch (error) {
            renderHoldingEmpty('持仓加载失败：' + error.message);
        }
    }

    async function refreshHoldingQuotes(silent = false) {
        if (!state.holdings.length) {
            renderHoldings();
            return;
        }
        // 拉行情 + K 线（技术止损需要）
        const promises = state.holdings.map(async (h) => {
            try {
                const [quote, kline] = await Promise.all([
                    api('/api/stocks/' + h.symbol + '/quote'),
                    api('/api/stocks/' + h.symbol + '/kline?limit=60'),
                ]);
                state.hModalKlineCache.set(h.symbol, kline);
                return { holding: h, quote, kline };
            } catch (ignored) {
                return { holding: h, quote: null, kline: null };
            }
        });
        const results = await Promise.all(promises);
        // 合并行情到 holding 对象
        const enriched = state.holdings.map((h) => {
            const match = results.find((r) => r.holding.id === h.id);
            if (match && match.quote) {
                return { ...h, quote: match.quote, kline: match.kline };
            }
            return { ...h, quote: null, kline: null };
        });
        state.holdings = enriched;
        renderHoldings();
    }

    function renderHoldings() {
        // 汇总
        renderHoldingSummary();
        // 列表
        const list = $('holdingList');
        list.innerHTML = '';

        if (!state.holdings.length) {
            const empty = el('div', 'holding-empty', '还没有持仓配置\n点击上方「+ 新增持仓」开始管理');
            list.append(empty);
            return;
        }

        // 按距止损距离排序（最危险的排前面）
        const sorted = [...state.holdings].sort((a, b) => {
            const da = getDistanceToStop(a);
            const db = getDistanceToStop(b);
            if (da === null && db === null) return 0;
            if (da === null) return 1;
            if (db === null) return -1;
            return da - db;
        });

        sorted.forEach((h) => list.append(renderHoldingItem(h)));
    }

    function renderHoldingEmpty(msg) {
        $('holdingSummary').innerHTML = '<div class="hs-empty">' + msg + '</div>';
        $('holdingList').innerHTML = '';
    }

    function renderHoldingSummary() {
        const box = $('holdingSummary');
        if (!state.holdings.length) {
            box.innerHTML = '<div class="hs-empty">暂无持仓</div>';
            return;
        }

        let totalCost = 0;
        let totalMarketValue = 0;
        let totalPnl = 0;
        let pnlCount = 0;
        let triggeredCount = 0;
        let nearCount = 0;

        state.holdings.forEach((h) => {
            const costNum = Number(h.cost || 0);
            const shares = Number(h.shares || 0);
            const costAmount = costNum * shares;
            totalCost += costAmount;

            if (h.quote && Number.isFinite(h.quote.price)) {
                const marketValue = h.quote.price * shares;
                totalMarketValue += marketValue;
                totalPnl += marketValue - costAmount;
                pnlCount++;
            }

            const dist = getDistanceToStop(h);
            if (dist !== null) {
                if (dist <= 0) triggeredCount++;
                else if (dist <= 3) nearCount++;
            }
        });

        const trend = trendClass(totalPnl);
        const marketValuePct = totalCost ? ((totalMarketValue - totalCost) / totalCost * 100) : 0;

        let warnTag = '';
        if (triggeredCount > 0) {
            warnTag = '<span class="hi-tag triggered" style="margin-left:auto">⚠ ' + triggeredCount + ' 只已触发止损</span>';
        } else if (nearCount > 0) {
            warnTag = '<span class="hi-tag near" style="margin-left:auto">⚡ ' + nearCount + ' 只接近止损</span>';
        }

        box.innerHTML = `
            <div class="hs-row">
                <span class="hs-label">总市值</span>
                <span class="hs-value">${money(totalMarketValue)}</span>
            </div>
            <div class="hs-row">
                <span class="hs-label">总成本</span>
                <span class="hs-value">${money(totalCost)}</span>
            </div>
            <div class="hs-row">
                <span class="hs-label">总盈亏</span>
                <span class="hs-value ${trend}">${totalPnl >= 0 ? '+' : ''}${money(totalPnl)} <small>${totalCost ? (marketValuePct >= 0 ? '+' : '') + marketValuePct.toFixed(2) + '%' : '--'}</small></span>
            </div>
            <div class="hs-sub">
                <span>持仓数 <b>${state.holdings.length}</b></span>
                <span>行情有效 <b>${pnlCount}</b></span>
                ${warnTag}
            </div>`;

        // 把总市值同步到「仓位与止损计算」的总资金输入框（未手动改写时）
        state.totalMarketValue = totalMarketValue;
        syncCapitalFromMarketValue();
    }

    function syncCapitalFromMarketValue() {
        const mv = state.totalMarketValue;
        if (!mv || mv <= 0) return;
        if (!state.capitalOverridden.riskCapital) {
            const el = $('riskCapital');
            if (el && Number(el.value) !== mv) {
                el.value = Math.round(mv);
            }
        }
        if (!state.capitalOverridden.calcCapital) {
            const el = $('calcCapital');
            if (el && Number(el.value) !== mv) {
                el.value = Math.round(mv);
            }
        }
    }

    function renderHoldingItem(h) {
        const item = el('div', 'holding-item');
        item.dataset.id = String(h.id);

        const cost = Number(h.cost || 0);
        const shares = Number(h.shares || 0);
        const name = h.quote ? h.quote.name : '--';
        const code = (h.symbol || '').toUpperCase();
        const price = h.quote ? h.quote.price : null;

        // 盈亏计算
        let pnl = null, pnlPct = null, trend = 'flat';
        if (price !== null && Number.isFinite(price)) {
            pnl = (price - cost) * shares;
            pnlPct = cost > 0 ? ((price - cost) / cost) * 100 : 0;
            trend = trendClass(pnlPct);
        }

        // 止损价
        const stop = calculateStopForHolding(h);
        const dist = getDistanceToStop(h);

        // 样式类
        let itemClass = '';
        let stopClass = '';
        let stopDistClass = 'safe';
        let stopDistText = '';
        let stopLabel = stop ? stop.label : '--';
        let stopPriceText = stop ? fmtNum(stop.price) : '计算中…';

        if (dist === null) {
            stopDistText = 'K线不足';
        } else if (dist <= 0) {
            itemClass = 'danger';
            stopClass = 'triggered';
            stopDistClass = 'danger';
            stopDistText = '已触发';
        } else if (dist <= 3) {
            itemClass = 'warn';
            stopDistClass = 'warn';
            stopDistText = '-' + dist.toFixed(1) + '%';
        } else {
            stopDistText = '-' + dist.toFixed(1) + '%';
        }

        if (itemClass) item.classList.add(itemClass);

        const rowPrice = price !== null
            ? `<div class="hi-quote">
                   <span class="hi-price ${trend}">${fmtNum(price)}</span>
                   <span class="hi-pct ${trend}">${pnl !== null ? (pnl >= 0 ? '+' : '') + pnlPct.toFixed(2) + '%' : '--'}</span>
               </div>`
            : `<div class="hi-quote">
                   <span class="hi-price flat">加载行情…</span>
               </div>`;

        const rowStop = stop
            ? `<div class="hi-stop ${stopClass}">
                   <span class="hi-stop-label">止损(${stopLabel})</span>
                   <span class="hi-stop-price">${stopPriceText}</span>
                   <span class="hi-stop-dist ${stopDistClass}">${stopDistText}</span>
               </div>`
            : `<div class="hi-stop ${stopClass}">
                   <span class="hi-stop-label">止损</span>
                   <span class="hi-stop-price" style="color:var(--muted);font-weight:normal">${stopPriceText}</span>
                   <span class="hi-stop-dist ${stopDistClass}">${stopDistText}</span>
               </div>`;

        item.innerHTML = `
            <div class="hi-head">
                <div>
                    <span class="hi-name">${name}</span>
                    <span class="hi-code">${code}</span>
                </div>
                <div class="hi-actions">
                    <button class="hi-add" title="加仓">＋</button>
                    <button class="hi-reduce" title="减仓">－</button>
                    <button class="hi-edit" title="编辑">✎</button>
                    <button class="hi-delete" title="删除">✕</button>
                </div>
            </div>
            ${rowPrice}
            <div class="hi-stats">
                <div class="hi-stat"><span>成本</span><b>${fmtNum(cost)}</b></div>
                <div class="hi-stat"><span>股数</span><b>${shares.toLocaleString()}</b></div>
                <div class="hi-stat"><span>市值</span><b>${price !== null ? money(price * shares) : '--'}</b></div>
                <div class="hi-stat"><span>盈亏</span><b class="${trend}">${pnl !== null ? (pnl >= 0 ? '+' : '') + money(pnl) : '--'}</b></div>
                <div class="hi-stat"><span>成本额</span><b>${money(cost * shares)}</b></div>
            </div>
            ${rowStop}`;

        item.querySelector('.hi-edit').addEventListener('click', () => openHoldingModal(h));
        item.querySelector('.hi-delete').addEventListener('click', () => confirmDeleteHolding(h));
        item.querySelector('.hi-add').addEventListener('click', (e) => { e.stopPropagation(); openAdjustModal(h, 'add'); });
        item.querySelector('.hi-reduce').addEventListener('click', (e) => { e.stopPropagation(); openAdjustModal(h, 'reduce'); });

        item.addEventListener('click', (e) => {
            if (e.target.closest('.hi-actions')) return;
            if (h.symbol) selectStock(h.symbol);
        });

        return item;
    }

    function calculateStopForHolding(h) {
        const mode = h.stopMode;
        const price = h.quote ? h.quote.price : null;
        if (price === null || !Number.isFinite(price)) return null;

        if (mode === 'pct') {
            const pct = Number(h.stopValue) || 5;
            return { price: price * (1 - pct / 100), label: pct + '%' };
        }
        // 技术位需要 K 线
        const kline = h.kline || h._klineCached || state.hModalKlineCache.get(h.symbol);
        if (!kline || kline.length < 5) return null;

        if (mode === 'ma5') return wrapMa(kline, 5, 'MA5');
        if (mode === 'ma10') return wrapMa(kline, 10, 'MA10');
        if (mode === 'ma20') return wrapMa(kline, 20, 'MA20');
        if (mode === 'low20') {
            const low = lowestOf(kline, 20);
            return low !== null ? { price: low, label: '20日低' } : null;
        }
        return null;
    }

    function wrapMa(kline, days, label) {
        const ma = movingAverageOf(kline, days);
        return ma !== null ? { price: ma, label: label } : null;
    }

    function getDistanceToStop(h) {
        const stop = calculateStopForHolding(h);
        const price = h.quote ? h.quote.price : null;
        if (!stop || price === null || !Number.isFinite(price)) return null;
        return ((price - stop.price) / price) * 100;
    }

    // ==================== 持仓 Modal ====================

    function bindHoldingModal() {
        $('addHoldingBtn').addEventListener('click', () => openHoldingModal(null));
        $('holdingModalClose').addEventListener('click', closeHoldingModal);
        $('hmCancel').addEventListener('click', closeHoldingModal);
        $('holdingModal').querySelector('.modal-mask').addEventListener('click', closeHoldingModal);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !$('holdingModal').hidden) closeHoldingModal();
        });

        $('hmStopMode').addEventListener('change', onHmStopModeChange);
        ['hmCost', 'hmShares', 'hmStopValue'].forEach((id) => $(id).addEventListener('input', updateHmPreview));

        $('hmSave').addEventListener('click', saveHolding);

        // 股票搜索
        bindHmStockSearch();
    }

    function bindHmStockSearch() {
        const input = $('hmStockInput');
        input.addEventListener('input', () => {
            clearTimeout(state.hModalStockTimer);
            const query = input.value.trim();
            if (!query) {
                hideHmSuggest();
                return;
            }
            state.hModalStockTimer = setTimeout(() => runHmSearch(query), 220);
        });
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && state.hModalStockSuggestions.length) {
                chooseHmStock(state.hModalStockSuggestions[0]);
            } else if (event.key === 'Escape') {
                hideHmSuggest();
            }
        });
        document.addEventListener('click', (event) => {
            if (!$('hmStockInput').closest('.modal-stock-search').contains(event.target)) {
                hideHmSuggest();
            }
        });
    }

    async function runHmSearch(query) {
        try {
            const items = await api('/api/stocks/search?q=' + encodeURIComponent(query));
            state.hModalStockSuggestions = items;
            renderHmSuggest(items);
        } catch (error) {
            hideHmSuggest();
        }
    }

    function renderHmSuggest(items) {
        const box = $('hmSuggest');
        box.innerHTML = '';
        if (!items.length) {
            box.append(el('div', 'suggest-empty', '未找到匹配的股票'));
            box.hidden = false;
            return;
        }
        items.slice(0, 10).forEach((item) => {
            const row = el('div', 'suggest-item');
            row.append(el('span', 'name', item.name), el('span', 'code', item.symbol.toUpperCase()));
            row.addEventListener('click', () => chooseHmStock(item));
            box.append(row);
        });
        box.hidden = false;
    }

    function hideHmSuggest() {
        $('hmSuggest').hidden = true;
        state.hModalStockSuggestions = [];
    }

    function chooseHmStock(item) {
        $('hmStockInput').value = '';
        hideHmSuggest();
        state.hModalStock = item;
        const selected = $('hmStockSelected');
        selected.classList.add('active');
        selected.innerHTML = '<span class="ss-name">' + item.name + '</span><span class="ss-meta">' + item.symbol.toUpperCase() + '</span>';
        updateHmPreview();
    }

    function openHoldingModal(holding) {
        state.hModalEditId = holding ? holding.id : null;
        state.hModalStock = null;

        $('holdingModalTitle').textContent = holding ? '编辑持仓' : '新增持仓';
        $('hmStockInput').value = '';
        const selected = $('hmStockSelected');
        selected.classList.remove('active');
        selected.textContent = '未选择股票';

        if (holding) {
            // 编辑模式
            state.hModalStock = { symbol: holding.symbol, name: holding.quote ? holding.quote.name : '--' };
            selected.classList.add('active');
            selected.innerHTML = '<span class="ss-name">' + (holding.quote ? holding.quote.name : '--') + '</span><span class="ss-meta">' + holding.symbol.toUpperCase() + '</span>';
            $('hmCost').value = Number(holding.cost).toFixed(2);
            $('hmShares').value = holding.shares;
            $('hmStopMode').value = holding.stopMode;
            if (holding.stopMode === 'pct') {
                $('hmStopValue').value = holding.stopValue || 5;
                $('hmStopValueLabel').hidden = false;
            } else {
                $('hmStopValueLabel').hidden = true;
            }
        } else {
            // 新增模式
            $('hmCost').value = '';
            $('hmShares').value = '';
            $('hmStopMode').value = 'pct';
            $('hmStopValue').value = '5';
            $('hmStopValueLabel').hidden = false;
        }

        updateHmPreview();
        $('holdingModal').hidden = false;
        setTimeout(() => $('hmStockInput').focus(), 50);
    }

    function closeHoldingModal() {
        $('holdingModal').hidden = true;
        state.hModalEditId = null;
        state.hModalStock = null;
        hideHmSuggest();
    }

    function onHmStopModeChange() {
        const mode = $('hmStopMode').value;
        $('hmStopValueLabel').hidden = mode !== 'pct';
        updateHmPreview();
    }

    function updateHmPreview() {
        const preview = $('hmPreview');
        const stock = state.hModalStock;
        if (!stock) {
            preview.hidden = true;
            return;
        }
        const cost = readNumber('hmCost');
        const shares = readNumber('hmShares');
        if (cost === null || shares === null || cost <= 0 || shares <= 0) {
            preview.hidden = true;
            return;
        }

        const mode = $('hmStopMode').value;
        const stopVal = readNumber('hmStopValue');
        const costAmount = cost * shares;
        let stopPrice;
        let modeLabel;

        if (mode === 'pct') {
            const pct = stopVal || 5;
            stopPrice = cost * (1 - pct / 100);
            modeLabel = pct + '%';
        } else {
            stopPrice = null;
            modeLabel = mode.toUpperCase();
        }

        let riskAmount = '';
        if (stopPrice !== null && stopPrice < cost) {
            riskAmount = money((cost - stopPrice) * shares);
        }

        preview.hidden = false;
        preview.classList.remove('warn');

        let warnHtml = '';
        if (stopPrice !== null && stopPrice >= cost) {
            warnHtml = '<div class="mp-warn">⚠ 止损价高于或等于成本价，不构成有效止损</div>';
            preview.classList.add('warn');
        }

        preview.innerHTML = `
            <div class="mp-title">配置预览</div>
            <div class="mp-rows">
                <span>成本金额</span><b>${money(costAmount)}</b>
                <span>止损方式</span><b>${modeLabel}</b>
                ${stopPrice !== null ? `<span>止损价</span><b>${fmtNum(stopPrice)}</b>` : `<span>止损价</span><b>技术位自动计算</b>`}
                ${riskAmount ? `<span>触发亏损</span><b>${riskAmount}</b>` : ''}
            </div>
            ${warnHtml}`;
    }

    async function saveHolding() {
        const stock = state.hModalStock;
        const cost = readNumber('hmCost');
        const shares = readNumber('hmShares');
        const stopMode = $('hmStopMode').value;
        const stopValue = stopMode === 'pct' ? readNumber('hmStopValue') : null;

        if (!stock) {
            toast('请先选择股票');
            return;
        }
        if (cost === null || cost <= 0) {
            toast('请输入有效的持仓成本');
            return;
        }
        if (shares === null || shares <= 0) {
            toast('请输入有效的持仓股数');
            return;
        }

        const body = {
            symbol: stock.symbol,
            cost: cost,
            shares: shares,
            stopMode: stopMode,
            stopValue: stopMode === 'pct' ? (stopValue || 5) : null,
        };

        try {
            if (state.hModalEditId !== null) {
                await api('/api/holdings/' + state.hModalEditId, {
                    method: 'PUT',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(body),
                });
                toast('持仓已更新');
            } else {
                await api('/api/holdings', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(body),
                });
                toast('持仓已添加');
            }
            closeHoldingModal();
            await loadHoldings();
        } catch (error) {
            toast('保存失败：' + error.message);
        }
    }

    async function confirmDeleteHolding(h) {
        if (!confirm('确定删除「' + (h.quote ? h.quote.name : h.symbol) + '」的持仓配置？')) return;
        try {
            await api('/api/holdings/' + h.id, {method: 'DELETE'});
            toast('持仓已删除');
            await loadHoldings();
        } catch (error) {
            toast('删除失败：' + error.message);
        }
    }

    // ==================== 加仓 / 减仓 ====================

    function bindAdjustModal() {
        $('adjustModalClose').addEventListener('click', closeAdjustModal);
        $('adjCancel').addEventListener('click', closeAdjustModal);
        $('adjustModal').querySelector('.modal-mask').addEventListener('click', closeAdjustModal);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !$('adjustModal').hidden) closeAdjustModal();
        });

        ['adjPrice', 'adjShares'].forEach((id) => $(id).addEventListener('input', updateAdjustPreview));
        $('adjConfirm').addEventListener('click', confirmAdjust);
    }

    function openAdjustModal(h, mode) {
        state.adjustMode = mode;
        state.adjustHolding = h;

        const isAdd = mode === 'add';
        $('adjustModalTitle').textContent = isAdd ? '加仓' : '减仓';
        $('adjSharesLabel').firstChild.textContent = isAdd ? '加仓股数' : '减仓股数';

        // 当前持仓信息
        const cost = Number(h.cost || 0);
        const shares = Number(h.shares || 0);
        const name = h.quote ? h.quote.name : h.symbol.toUpperCase();
        const price = h.quote ? h.quote.price : null;

        $('adjustSummary').innerHTML = `
            <div class="as-title">${name} · ${h.symbol.toUpperCase()}</div>
            <div class="as-row"><span>当前成本</span><b>${fmtNum(cost)}</b></div>
            <div class="as-row"><span>当前股数</span><b>${shares.toLocaleString()}</b></div>
            <div class="as-row"><span>当前市值</span><b>${price !== null ? money(price * shares) : '--'}</b></div>
        `;

        // 默认成交价填现价
        $('adjPrice').value = price !== null ? Number(price).toFixed(2) : cost.toFixed(2);
        $('adjShares').value = '100';

        updateAdjustPreview();
        $('adjustModal').hidden = false;
        setTimeout(() => $('adjPrice').focus(), 50);
    }

    function closeAdjustModal() {
        $('adjustModal').hidden = true;
        state.adjustHolding = null;
    }

    function updateAdjustPreview() {
        const preview = $('adjPreview');
        const h = state.adjustHolding;
        if (!h) { preview.hidden = true; return; }

        const price = readNumber('adjPrice');
        const inputShares = readNumber('adjShares');
        if (price === null || inputShares === null || price <= 0 || inputShares <= 0) {
            preview.hidden = true; return;
        }

        const isAdd = state.adjustMode === 'add';
        const delta = isAdd ? inputShares : -inputShares;
        const oldCost = Number(h.cost || 0);
        const oldShares = Number(h.shares || 0);
        const newShares = oldShares + delta;

        if (newShares <= 0) {
            preview.hidden = false;
            preview.classList.add('warn');
            preview.classList.remove('ok');
            preview.innerHTML = '<div class="mp-warn">减仓后股数为 0，将直接清仓删除该持仓</div>';
            return;
        }

        if (newShares < 0) {
            preview.hidden = false;
            preview.classList.add('warn');
            preview.classList.remove('ok');
            preview.innerHTML = '<div class="mp-warn">减仓股数超过当前持仓（当前 ' + oldShares.toLocaleString() + ' 股）</div>';
            return;
        }

        const oldCostAmount = oldCost * oldShares;
        const adjustAmount = price * delta;
        // 统一资金流口径：新成本 = (原总成本 + 本次成交金额) / 新股数
        const newCost = (oldCostAmount + adjustAmount) / newShares;
        const marketValue = newShares * price;

        preview.hidden = false;
        preview.classList.remove('warn');
        preview.classList.add('ok');

        // 成本变化：两种操作都显示，成本降低 = 好事（绿），成本升高 = 坏事（红）
        const costDiff = newCost - oldCost;
        let costChangeHtml;
        if (Math.abs(costDiff) < 0.002) {
            costChangeHtml = '<span>成本变化</span><b style="color:var(--muted)">持平</b>';
        } else if (costDiff < 0) {
            costChangeHtml = '<span>成本变化</span><b style="color:var(--down)">↓ ' + fmtNum(costDiff) + '</b>';
        } else {
            costChangeHtml = '<span>成本变化</span><b style="color:var(--up)">↑ +' + fmtNum(costDiff) + '</b>';
        }

        preview.innerHTML = `
            <div class="mp-title">调整预览</div>
            <div class="mp-rows">
                <span>${isAdd ? '加仓金额' : '减仓收回'}</span><b>${money(Math.abs(adjustAmount))}</b>
                <span>调整后股数</span><b>${newShares.toLocaleString()} 股</b>
                <span>新成本</span><b>${fmtNum(newCost)}</b>
                ${costChangeHtml}
                <span>调整后市值</span><b>${money(marketValue)}</b>
            </div>`;
    }

    async function confirmAdjust() {
        const h = state.adjustHolding;
        if (!h) return;

        const price = readNumber('adjPrice');
        const inputShares = readNumber('adjShares');
        if (price === null || price <= 0) { toast('请输入有效的成交价'); return; }
        if (inputShares === null || inputShares <= 0) { toast('请输入有效的股数'); return; }

        const isAdd = state.adjustMode === 'add';
        const delta = isAdd ? inputShares : -inputShares;
        const oldShares = Number(h.shares || 0);
        if (oldShares + delta < 0) { toast('减仓股数超过当前持仓'); return; }

        const action = isAdd ? '加仓' : '减仓';
        try {
            const result = await api('/api/holdings/' + h.id + '/adjust', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ price: price, shares: delta }),
            });
            if (result && result.closed) {
                toast(action + '完成，持仓已清仓删除');
            } else {
                toast(action + '完成');
            }
            closeAdjustModal();
            await loadHoldings();
        } catch (error) {
            toast(action + '失败：' + error.message);
        }
    }

    // ==================== 收益曲线 ====================

    async function loadProfitCurve(holdingId) {
        state.profitHoldingId = holdingId;
        $('profitSummary').hidden = true;
        try {
            const data = await api('/api/holdings/' + holdingId + '/profit-curve');
            state.profitData = data;
            // 更新卡片标题
            const holding = (state.holdings || []).find((h) => h.id === holdingId);
            const name = holding && holding.quote ? holding.quote.name : (holding ? holding.symbol.toUpperCase() : '');
            $('profitCardTitle').textContent = name ? name + ' · 收益曲线' : '持仓收益曲线';
            $('profitCardDesc').textContent = '建仓价 ' + fmtNum(data.cost) + ' × ' + data.shares.toLocaleString() + ' 股 · 建仓日期 ' + (data.createdAt || '').substring(0, 10);
            drawProfitChart(data);
            renderProfitSummary(data);
            // 收益曲线加载完后重新计算止损结果（peakControl 模式依赖收益曲线）并刷新快照
            calcStockStop();
            renderAllStops();
        } catch (error) {
            clearProfitChart();
            toast('收益曲线加载失败：' + error.message);
        }
    }

    function clearProfitChart() {
        state.profitData = null;
        state.profitHoldingId = null;
        $('profitCardTitle').textContent = '持仓收益曲线';
        $('profitCardDesc').textContent = '请先在左侧选择一只已持有的股票，查看建仓以来的收益走势。';
        $('profitSummary').hidden = true;
        if (state.profitChart) {
            state.profitChart.dispose();
            state.profitChart = null;
        }
        const box = $('profitChart');
        box.innerHTML = '<div class="profit-placeholder">选择持仓股票后展示收益曲线</div>';
    }

    function ensureProfitChart() {
        if (!state.profitChart) {
            const box = $('profitChart');
            // 先清空占位符再 init，确保容器有尺寸（visible + 无子元素干扰）
            box.innerHTML = '';
            state.profitChart = echarts.init(box);
        }
        return state.profitChart;
    }

    function drawProfitChart(data) {
        if (!data || !data.dates || !data.dates.length) {
            clearProfitChart();
            return;
        }

        const mode = state.profitMode; // 'pct' | 'amount' | 'asset'
        const dates = data.dates.map((d) => d.substring(5)); // MM-DD
        let stockData, indexData, yAxisFormatter, tooltipUnit;

        if (mode === 'pct') {
            stockData = data.pnlPcts;
            indexData = data.indexPcts;
            yAxisFormatter = (v) => v.toFixed(1) + '%';
            tooltipUnit = '%';
        } else if (mode === 'amount') {
            stockData = data.pnlAmounts;
            indexData = null; // 指数没有金额对比
            yAxisFormatter = (v) => money(v);
            tooltipUnit = '元';
        } else {
            stockData = data.totalAssets;
            indexData = null;
            yAxisFormatter = (v) => money(v);
            tooltipUnit = '元';
        }

        const stockColor = '#ef4b5b';
        const indexColor = '#4aa3ff';
        const hasMultiple = stockData.length >= 2;

        const series = [
            {
                name: mode === 'pct' ? '个股收益率' : (mode === 'amount' ? '盈亏金额' : '总资产'),
                type: 'line',
                data: stockData,
                symbol: hasMultiple ? 'none' : 'circle',
                symbolSize: 8,
                smooth: false,
                lineStyle: {width: 2, color: stockColor},
                itemStyle: {color: stockColor},
                areaStyle: hasMultiple ? {
                    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                        {offset: 0, color: 'rgba(239, 75, 91, 0.35)'},
                        {offset: 1, color: 'rgba(239, 75, 91, 0.02)'},
                    ]),
                } : undefined,
            },
        ];

        if (mode === 'pct' && indexData) {
            series.push({
                name: '上证指数',
                type: 'line',
                data: indexData,
                symbol: 'none',
                smooth: false,
                lineStyle: {width: 1.8, color: indexColor, type: 'dashed'},
                itemStyle: {color: indexColor},
            });
        }

        const option = {
            animation: false,
            backgroundColor: 'transparent',
            textStyle: {color: '#8b98a9', fontSize: 11},
            tooltip: {
                trigger: 'axis',
                backgroundColor: 'rgba(15, 21, 30, 0.96)',
                borderColor: '#263244',
                textStyle: {color: '#dbe4f0', fontSize: 12},
                formatter: (params) => {
                    const idx = params[0].dataIndex;
                    const date = data.dates[idx];
                    let html = '<div style="font-weight:600;margin-bottom:4px">' + date + '</div>';
                    params.forEach((p) => {
                        let val;
                        if (mode === 'pct') {
                            val = p.data != null ? p.data.toFixed(2) + '%' : '--';
                        } else {
                            val = p.data != null ? money(p.data) : '--';
                        }
                        const color = p.seriesName === '上证指数' ? indexColor : stockColor;
                        html += '<div style="display:flex;justify-content:space-between;gap:16px">'
                            + '<span>' + p.marker + ' ' + p.seriesName + '</span>'
                            + '<b style="color:' + color + '">' + val + '</b>'
                            + '</div>';
                    });
                    return html;
                },
            },
            legend: mode === 'pct'
                ? {
                    data: ['个股收益率', '上证指数'],
                    top: 0,
                    right: 0,
                    textStyle: {color: '#8b98a9', fontSize: 11},
                }
                : undefined,
            grid: {left: 60, right: 20, top: mode === 'pct' ? 36 : 18, bottom: 30},
            xAxis: {
                type: 'category',
                data: dates,
                boundaryGap: false,
                axisLine: {lineStyle: {color: '#263244'}},
                axisTick: {show: false},
                axisLabel: {
                    color: '#7d8b9e',
                    // 锚点（第一个 category）不显示日期标签
                    formatter: (value, index) => (index === 0 ? '' : value),
                },
                splitLine: {show: false},
            },
            yAxis: {
                scale: true,
                splitLine: {lineStyle: {color: '#1a2432'}},
                axisLabel: {color: '#7d8b9e', formatter: yAxisFormatter},
                // 单点或平点时给一点上下空间，避免曲线压扁
                min: (value) => {
                    if (value.max === value.min) {
                        return value.min - Math.max(Math.abs(value.min) * 0.1, 1);
                    }
                    return Math.min(value.min, value.max > 0 ? 0 : value.min);
                },
                max: (value) => {
                    if (value.max === value.min) {
                        return value.max + Math.max(Math.abs(value.max) * 0.1, 1);
                    }
                    return Math.max(value.max, value.min < 0 ? 0 : value.max);
                },
            },
            series: series,
        };

        // 总资产模式下，加一条成本基准线
        if (mode === 'asset') {
            option.series[0].markLine = {
                silent: true,
                symbol: 'none',
                label: {
                    formatter: '成本 ' + money(data.costAmount),
                    color: '#7d8b9e',
                    position: 'insideEndTop',
                },
                lineStyle: {color: '#5c6b80', type: 'dashed', width: 1},
                data: [{yAxis: data.costAmount}],
            };
        } else if (mode === 'pct' || mode === 'amount') {
            // 收益率 / 盈亏金额模式下，加一条 0 基准线
            option.series[0].markLine = {
                silent: true,
                symbol: 'none',
                lineStyle: {color: '#5c6b80', type: 'dashed', width: 1},
                data: [{yAxis: 0}],
            };
        }

        // 确保 echarts 实例存在（内部会清空占位符），再设置选项
        const chart = ensureProfitChart();
        // 先 setOption 再 resize（某些浏览器 resize 必须在 option 之后）
        chart.setOption(option, true);
        requestAnimationFrame(() => {
            chart.resize();
            // 第二次 resize 确保在 layout 之后
            setTimeout(() => chart.resize(), 50);
        });
    }

    function renderProfitSummary(data) {
        if (!data || !data.dates || !data.dates.length) {
            $('profitSummary').hidden = true;
            return;
        }

        const mode = state.profitMode;
        const lastIdx = data.pnlPcts.length - 1;
        const pnlPct = data.pnlPcts[lastIdx];
        const pnlAmount = data.pnlAmounts[lastIdx];
        const totalAsset = data.totalAssets[lastIdx];
        const indexPct = data.indexPcts[lastIdx];

        const trendClass = pnlAmount >= 0 ? 'up' : 'down';
        const period = data.createdAt ? data.createdAt.substring(0, 10) + ' 起' : '';

        // 计算跑赢指数多少（仅收益率模式有意义）
        let beatIndexHtml = '';
        if (mode === 'pct' && indexPct != null) {
            const beat = pnlPct - indexPct;
            const beatClass = beat >= 0 ? 'up' : 'down';
            beatIndexHtml = '<div class="ps-item">'
                + '<span class="ps-label">跑赢指数</span>'
                + '<span class="ps-value ' + beatClass + '">' + (beat >= 0 ? '+' : '') + beat.toFixed(2) + '%</span>'
                + '</div>';
        }

        $('profitSummary').innerHTML = `
            <div class="ps-item">
                <span class="ps-label">总收益率</span>
                <span class="ps-value ${trendClass}">${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%</span>
            </div>
            <div class="ps-item">
                <span class="ps-label">盈亏金额</span>
                <span class="ps-value ${trendClass}">${pnlAmount >= 0 ? '+' : ''}${money(pnlAmount)}</span>
            </div>
            <div class="ps-item">
                <span class="ps-label">当前市值</span>
                <span class="ps-value">${money(totalAsset)}</span>
            </div>
            ${beatIndexHtml}
            <div class="ps-period">${period} · 共 ${data.dates.length} 个交易日</div>
        `;
        $('profitSummary').hidden = false;
    }

    // ==================== 加仓记录 ====================

    async function loadAdjustments(holdingId) {
        try {
            const data = await api('/api/holdings/' + holdingId + '/adjustments');
            state.adjustLog = data;

            // 自动计算总资金 = 所有持仓当前市值之和（用 quote.price × shares）
            // 如果已经有用户手动输入的非零值，就不覆盖
            if (!state.totalCapital || $('adjustTotalCapital').value === '0') {
                let totalMv = 0;
                (state.holdings || []).forEach((h) => {
                    const price = h.quote ? (h.quote.price || 0) : Number(h.cost || 0);
                    totalMv += price * (h.shares || 0);
                });
                const rounded = Math.round(totalMv);
                state.totalCapital = rounded;
                $('adjustTotalCapital').value = rounded;
            }

            // 更新标题
            const holding = (state.holdings || []).find((h) => h.id === holdingId);
            state.adjustHolding = holding; // 保存当前持仓引用，用于获取当前价
            const name = holding && holding.quote ? holding.quote.name : (holding ? holding.symbol.toUpperCase() : '');
            $('adjustCardTitle').textContent = (name ? name + ' · ' : '') + '加仓记录 · 止损建议';
            renderAdjustTable(data);
            // 加仓记录加载完后重新渲染止损快照（需要建仓/加仓日期）
            renderAllStops();
        } catch (error) {
            clearAdjustTable();
            toast('交易流水加载失败：' + error.message);
        }
    }

    // ===== 止损快照持久化 =====
    async function loadStopSnapshots(holdingId) {
        try {
            const data = await api('/api/holdings/' + holdingId + '/stop-snapshots');
            state.stopSnapshots = data || [];
            renderAllStops();
        } catch (e) {
            state.stopSnapshots = [];
        }
    }

    // 把 renderAllStops 当前算出的 rows 中 "实时" 那一格保存到 DB
    async function saveTodaySnapshot() {
        const holding = (state.holdings || []).find((h) => h.symbol === (state.riskStock || {}).symbol);
        if (!holding) { toast('请先选中持仓股票'); return; }
        const saved = await autoPersistStopSnapshots(holding.id, [{tag: '实时', date: new Date().toISOString().substring(0,10), ...computeTodayRow()}], 0, 0, 0, 0, 0);
        if (saved.length > 0) toast('今日快照已保存');
    }

    // 异步自动入库：把 pending rows（建仓/加仓）POST 到 DB，成功后刷新 state.stopSnapshots
    async function autoPersistStopSnapshots(holdingId, rows, capital, riskPct, riskBudget, retracePct, calcShares) {
        try {
            const savedRows = [];
            for (const r of rows) {
                const payload = buildSnapshotPayload(r, capital, riskPct, retracePct);
                // riskShares 统一用 calcShares（和 renderAllStops 口径一致）
                payload.riskShares = calcShares || null;
                const res = await api('/api/holdings/' + holdingId + '/stop-snapshots', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify(payload),
                });
                savedRows.push({snapshotDate: res.snapshotDate, ...payload});
            }
            // 合并到 state.stopSnapshots 并重新渲染
            const existing = state.stopSnapshots || [];
            const newMap = new Map();
            for (const s of existing) newMap.set(s.snapshotDate, s);
            for (const s of savedRows) newMap.set(s.snapshotDate, s); // 覆盖
            state.stopSnapshots = [...newMap.values()].sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate));
            renderAllStops();
        } catch (e) {
            console.warn('autoPersistStopSnapshots failed:', e);
        }
    }

    // 从 renderAllStops 算出的一行，转成 StopSnapshot payload
    function buildSnapshotPayload(r, capital, riskPct, retracePct) {
        return {
            snapshotDate: r.date,
            closePrice: r.close != null ? +Number(r.close).toFixed(3) : null,
            capital: capital || null,
            riskPct: riskPct || null,
            retracePct: retracePct != null ? retracePct : null,
            peakRetrace: r.peakRetrace != null ? +Number(r.peakRetrace).toFixed(3) : null,
            riskBudget:  r.riskBudget  != null ? +Number(r.riskBudget).toFixed(3)  : null,
            pct5:        r.pct5        != null ? +Number(r.pct5).toFixed(3)        : null,
            pct8:        r.pct8        != null ? +Number(r.pct8).toFixed(3)        : null,
            ma5:         r.ma5         != null ? +Number(r.ma5).toFixed(3)         : null,
            ma10:        r.ma10        != null ? +Number(r.ma10).toFixed(3)        : null,
            ma20:        r.ma20        != null ? +Number(r.ma20).toFixed(3)        : null,
            low20:       r.low20       != null ? +Number(r.low20).toFixed(3)       : null,
        };
    }

    function computeTodayRow() {
        const stock = state.riskStock;
        if (!stock || !stock.kline) return {};
        const holding = (state.holdings || []).find((h) => h.symbol === stock.symbol);
        const kline = stock.kline;
        const kIdx = kline.length - 1;
        const sliceEnd = kIdx + 1;
        const slice = kline.slice(0, sliceEnd);
        const ma5 = slice.length >= 5 ? movingAverageOf(slice, 5) : null;
        const ma10 = slice.length >= 10 ? movingAverageOf(slice, 10) : null;
        const ma20 = slice.length >= 20 ? movingAverageOf(slice, 20) : null;
        const low20 = slice.length >= 20 ? lowestOf(slice, 20) : null;

        let peakRetracePrice = null;
        if (holding && holding.cost) {
            const cost = Number(holding.cost);
            const pd = state.profitData;
            let peakPct = 0;
            if (pd && pd.pnlPcts && pd.pnlPcts.length > 1) {
                for (const p of pd.pnlPcts) if (p > peakPct) peakPct = p;
            } else {
                peakPct = (stock.quote.price - cost) / cost * 100;
            }
            const peakClose = cost * (1 + peakPct / 100);
            const retracePct = readNumber('peakRetrace') || 5;
            peakRetracePrice = peakClose * (1 - retracePct / 100);
        }

        const close = stock.quote.price;
        const riskBudget = (readNumber('riskCapital') || 100000) * (readNumber('riskRisk') || 1) / 100;
        const rawShares = readNumber('riskHolding');
        const userShares = (rawShares !== null && rawShares > 0) ? rawShares : (holding ? Number(holding.shares || 0) : 1000);
        let calcShares = Math.floor(userShares / 100) * 100;
        if (calcShares < 100) calcShares = 100;
        const riskPerShare = riskBudget / calcShares;

        return {
            close, peakRetrace: peakRetracePrice, riskBudget: close - riskPerShare,
            pct5: close * 0.95, pct8: close * 0.92,
            ma5, ma10, ma20, low20,
        };
    }

    function clearAdjustTable() {
        state.adjustLog = null;
        $('adjustTableBody').innerHTML = '<tr class="adjust-empty"><td colspan="13">选择持仓股票后展示交易流水</td></tr>';
    }

    function renderAdjustTable(logs) {
        const tbody = $('adjustTableBody');
        const totalCapital = state.totalCapital || 0;
        const curPrice = state.adjustHolding && state.adjustHolding.quote ? Number(state.adjustHolding.quote.price) : 0;
        let html = '';
        let totalCost = 0;
        let totalShares = 0;

        logs.forEach((row, i) => {
            const tradeType = row.tradeType;
            const price = Number(row.price);
            const shares = Number(row.shares);
            const amount = Number(row.amount);
            const dateStr = row.tradeAt.substring(0, 16).replace('T', ' ');

            const capitalStopPct = Number(row.capitalStopPct || 1.0);
            const capitalStopShares = Number(row.capitalStopShares || 0);
            const pctStopPct = Number(row.pctStopPct || 5.0);
            const pctStopShares = Number(row.pctStopShares || 0);

            // 累计
            totalShares += shares;
            if (shares > 0) { totalCost += amount; } else { totalCost -= amount; }

            const isBuy = shares > 0;
            const absShares = Math.abs(shares);

            // ====== 总仓位止损计算 ======
            let capStopPrice = null, capProfit = null;
            if (isBuy && capitalStopShares > 0 && totalCapital > 0) {
                const riskBudget = totalCapital * capitalStopPct / 100; // 全仓风险预算
                const perShareRisk = riskBudget / absShares; // 每股承担的风险
                capStopPrice = Math.max(price - perShareRisk, 0.01); // 不管止损多少股，止损价相同
                capProfit = (capStopPrice - price) * capitalStopShares; // 按实际止损股数等比例缩放
            }

            // ====== 浮亏止损计算（按当前价，收益 vs 成本价）======
            let pctStopPrice = null, pctProfit = null;
            if (isBuy && pctStopShares > 0 && curPrice > 0) {
                pctStopPrice = Math.max(curPrice * (1 - pctStopPct / 100), 0.01);
                pctProfit = (pctStopPrice - price) * pctStopShares; // vs 成本价 → 实际盈亏
            }

            // 类型 tag
            const typeLabel = tradeType === 'open' ? '建仓'
                : tradeType === 'add' ? '加仓'
                : tradeType === 'reduce' ? '减仓' : tradeType;
            const typeClass = 'type-' + tradeType;

            // 收益颜色：正数红色(.up 赚)，负数绿色(.down 亏) —— A股风格
            const profitCls = (v) => v != null ? (v >= 0 ? 'up' : 'down') : '';
            const profitFmt = (v) => v != null
                ? (v >= 0 ? '+' : '-') + '¥' + money(Math.abs(v))
                : null;

            // 单元格渲染
            const capPriceCell = capStopPrice != null
                ? `<span class="up">¥${capStopPrice.toFixed(2)}</span><br><span class="adjust-sub">${capitalStopPct.toFixed(1)}%</span>`
                : '<span style="color:#5c6b80">—</span>';
            const capAmountCell = capProfit != null
                ? `<span class="${profitCls(capProfit)}">${profitFmt(capProfit)}</span>`
                : '<span style="color:#5c6b80">—</span>';
            const capSharesCell = capitalStopShares > 0
                ? `${capitalStopShares.toLocaleString()}`
                : '<span style="color:#5c6b80">—</span>';

            const pctPriceCell = pctStopPrice != null
                ? `<span class="up">¥${pctStopPrice.toFixed(2)}</span><br><span class="adjust-sub">-${pctStopPct.toFixed(1)}%</span>`
                : '<span style="color:#5c6b80">—</span>';
            const pctAmountCell = pctProfit != null
                ? `<span class="${profitCls(pctProfit)}">${profitFmt(pctProfit)}</span>`
                : '<span style="color:#5c6b80">—</span>';
            const pctSharesCell = pctStopShares > 0
                ? `${pctStopShares.toLocaleString()}`
                : '<span style="color:#5c6b80">—</span>';

            const editCell = isBuy
                ? `<a class="adjust-stop-edit" data-id="${row.id}" data-idx="${i}" title="点击编辑两种止损方式">编辑</a>`
                : '<span style="color:#5c6b80">—</span>';

            html += `
                <tr>
                    <td>${dateStr}</td>
                    <td><span class="type-tag ${typeClass}">${typeLabel}</span></td>
                    <td>¥${price.toFixed(2)}</td>
                    <td style="color:${shares > 0 ? '#ef4b5b' : '#69bb72'}">${shares > 0 ? '+' : ''}${shares.toLocaleString()}</td>
                    <td style="color:${amount >= 0 ? '#dbe4f0' : '#69bb72'}">${amount >= 0 ? '¥' : '-¥'}${money(Math.abs(amount))}</td>
                    <td>${totalShares.toLocaleString()}</td>
                    <td>${capPriceCell}</td>
                    <td>${capAmountCell}</td>
                    <td>${capSharesCell}</td>
                    <td>${pctPriceCell}</td>
                    <td>${pctAmountCell}</td>
                    <td>${pctSharesCell}</td>
                    <td>${editCell}</td>
                </tr>
            `;
        });

        tbody.innerHTML = html;

        // 绑定编辑点击事件
        tbody.querySelectorAll('.adjust-stop-edit').forEach((el) => {
            el.addEventListener('click', () => {
                openStopEditor(Number(el.dataset.id), Number(el.dataset.idx));
            });
        });
    }

    /**
     * 弹出单笔止损方式编辑弹窗（同时编辑总仓位止损 + 浮亏止损）
     */
    function openStopEditor(logId, idx) {
        const row = state.adjustLog[idx];
        if (!row) return;

        const price = Number(row.price);
        const totalShares = Math.abs(Number(row.shares)); // 该笔总股数
        const capital = state.totalCapital || 0;
        const curPrice = state.adjustHolding && state.adjustHolding.quote
            ? Number(state.adjustHolding.quote.price) : price; // 当前价，浮亏止损按此计算

        const curCapPct = Number(row.capitalStopPct || 1.0);
        const curCapShares = Number(row.capitalStopShares || 0);
        const curPctPct = Number(row.pctStopPct || 5.0);
        const curPctShares = Number(row.pctStopShares || 0);

        closeStopEditor();

        const overlay = document.createElement('div');
        overlay.className = 'adjust-modal-overlay';
        overlay.innerHTML = `
            <div class="adjust-modal adjust-modal-wide">
                <div class="adjust-modal-head">
                    <h4>止损配置 · 成本¥${price.toFixed(2)} / 现价¥${curPrice.toFixed(2)} × ${totalShares}股</h4>
                    <button class="adjust-modal-close">×</button>
                </div>
                <div class="adjust-modal-body">
                    <!-- 总仓位止损 -->
                    <div class="adjust-modal-group">
                        <div class="adjust-modal-group-title">总资金风险止损</div>
                        <div class="adjust-modal-row">
                            <label>风险比例</label>
                            <div class="adjust-pct-input-wrap">
                                <input id="capStopPct" type="number" min="0" max="2" step="0.1" value="${curCapPct.toFixed(1)}">
                                <span>%（上限 2%）</span>
                            </div>
                        </div>
                        <div class="adjust-modal-row">
                            <label>止损股数</label>
                            <input id="capStopShares" type="number" min="0" max="${totalShares}" step="1" value="${curCapShares}">
                        </div>
                        <div class="adjust-modal-preview" id="capStopPreview"></div>
                    </div>

                    <!-- 浮亏止损 -->
                    <div class="adjust-modal-group">
                        <div class="adjust-modal-group-title">该笔价格百分比止损</div>
                        <div class="adjust-modal-row">
                            <label>价格止损</label>
                            <div class="adjust-pct-input-wrap">
                                <input id="pctStopPct" type="number" min="0" max="50" step="0.1" value="${curPctPct.toFixed(1)}">
                                <span>%</span>
                            </div>
                        </div>
                        <div class="adjust-modal-row">
                            <label>止损股数</label>
                            <input id="pctStopShares" type="number" min="0" max="${totalShares}" step="1" value="${curPctShares}">
                        </div>
                        <div class="adjust-modal-preview" id="pctStopPreview"></div>
                    </div>

                    <div class="adjust-modal-sum" id="stopSumLine">合计：止损 <b>0</b> / ${totalShares} 股</div>
                </div>
                <div class="adjust-modal-foot">
                    <button class="btn-secondary adjust-modal-cancel">取消</button>
                    <button class="btn-primary adjust-modal-save">保存</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const close = () => overlay.remove();
        overlay.querySelector('.adjust-modal-close').addEventListener('click', close);
        overlay.querySelector('.adjust-modal-cancel').addEventListener('click', close);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

        // 预览计算
        const preview = () => {
            const capPct = Number($('capStopPct').value) || 0;
            const capShares = Math.min(Math.max(Number($('capStopShares').value) || 0, 0), totalShares);
            const pctPct = Number($('pctStopPct').value) || 0;
            const pctShares = Math.min(Math.max(Number($('pctStopShares').value) || 0, 0), totalShares);

            // 总仓位止损预览
            if (capShares > 0 && capPct > 0 && capital > 0) {
                const riskBudget = capital * capPct / 100; // 全仓风险
                const perShareRisk = riskBudget / totalShares;
                const capStopPrice = Math.max(price - perShareRisk, 0.01);
                const capProfit = (capStopPrice - price) * capShares;
                const pfCls = capProfit >= 0 ? 'up' : 'down';
                const pfStr = (capProfit >= 0 ? '+' : '-') + '¥' + money(Math.abs(capProfit));
                $('capStopPreview').innerHTML =
                    `止损价 <b class="up">¥${capStopPrice.toFixed(2)}</b>` +
                    ` · 止损收益 <b class="${pfCls}">${pfStr}</b>` +
                    ` · 单股 ${capProfit >= 0 ? '赚' : '亏'} <b class="${pfCls}">¥${perShareRisk.toFixed(2)}</b>` +
                    ` · 全仓风险 ¥${money(riskBudget)}`;
            } else if (capShares > 0 && capPct > 0) {
                $('capStopPreview').innerHTML = '<span style="color:#7d8b9e">请填写总资金以计算</span>';
            } else {
                $('capStopPreview').innerHTML = '<span style="color:#7d8b9e">（未启用，止损股数为 0）</span>';
            }

            // 浮亏止损预览（止损价按当前价，收益 vs 成本价）
            if (pctShares > 0 && pctPct > 0) {
                const pctStopPrice = Math.max(curPrice * (1 - pctPct / 100), 0.01);
                const pctProfit = (pctStopPrice - price) * pctShares;
                const pfCls = pctProfit >= 0 ? 'up' : 'down';
                const pfStr = (pctProfit >= 0 ? '+' : '-') + '¥' + money(Math.abs(pctProfit));
                $('pctStopPreview').innerHTML =
                    `止损价 <b class="up">¥${pctStopPrice.toFixed(2)}</b>` +
                    ` · 止损收益 <b class="${pfCls}">${pfStr}</b>` +
                    ` · 基于现价 ¥${curPrice.toFixed(2)}`;
            } else {
                $('pctStopPreview').innerHTML = '<span style="color:#7d8b9e">（未启用，止损股数为 0）</span>';
            }

            // 合计校验
            const totalStop = capShares + pctShares;
            const sumLine = $('stopSumLine');
            if (totalStop > totalShares) {
                sumLine.innerHTML = `<span style="color:#ef4b5b">合计：止损 <b>${totalStop}</b> / ${totalShares} 股 ⚠️ 超出上限！</span>`;
            } else {
                sumLine.innerHTML = `合计：止损 <b>${totalStop}</b> / ${totalShares} 股`;
            }

            // 同步股数输入框的 max，避免互相超过
            $('capStopShares').max = totalShares - pctShares;
            $('pctStopShares').max = totalShares - capShares;
        };

        // 绑定所有输入事件
        ['capStopPct', 'capStopShares', 'pctStopPct', 'pctStopShares'].forEach((id) => {
            $(id).addEventListener('input', preview);
        });

        // capital 模式自动截断 2% 上限
        $('capStopPct').addEventListener('change', () => {
            if (Number($('capStopPct').value) > 2) {
                $('capStopPct').value = 2;
                toast('总资金风险比例上限 2%');
            }
        });

        preview();

        // 保存
        overlay.querySelector('.adjust-modal-save').addEventListener('click', async () => {
            let capPct = Number($('capStopPct').value) || 0;
            let capShares = Math.max(Number($('capStopShares').value) || 0, 0);
            let pctPct = Number($('pctStopPct').value) || 0;
            let pctShares = Math.max(Number($('pctStopShares').value) || 0, 0);

            // 校验
            if (capPct > 2) { capPct = 2; $('capStopPct').value = 2; }
            if (capShares + pctShares > totalShares) {
                toast('止损股数合计不能超过 ' + totalShares + '，已自动截断');
                if (capShares > totalShares) { capShares = totalShares; pctShares = 0; }
                else { pctShares = totalShares - capShares; }
            }

            row.capitalStopPct = capPct;
            row.capitalStopShares = capShares;
            row.pctStopPct = pctPct;
            row.pctStopShares = pctShares;
            renderAdjustTable(state.adjustLog);

            // 同步后端（仅真实流水）
            if (row.id > 0) {
                try {
                    await api('/api/holdings/adjustments/' + row.id + '/stop', {
                        method: 'PUT',
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify({
                            capitalStopPct: capPct,
                            capitalStopShares: capShares,
                            pctStopPct: pctPct,
                            pctStopShares: pctShares,
                        }),
                    });
                } catch (err) {
                    toast('保存止损配置失败：' + err.message);
                }
            }
            close();
        });
    }

    function closeStopEditor() {
        const old = document.querySelector('.adjust-modal-overlay');
        if (old) old.remove();
    }
})();
