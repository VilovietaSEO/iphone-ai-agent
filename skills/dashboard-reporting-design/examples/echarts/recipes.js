(() => {
  const small = () => matchMedia('(max-width: 600px)').matches;
  const column = (rows, index) => rows.map(row => row[index]);
  const grid = { left: 12, right: 18, top: 42, bottom: 12, outerBoundsMode: 'same' };
  const category = data => ({ type: 'category', data, axisTick: { show: false } });
  const percentage = { type: 'value', min: 0, max: 100, axisLabel: { formatter: '{value}%' } };
  const axisTooltip = { trigger: 'axis', confine: true };
  const dot = '#175cd3';
  const line = (name, data, type = 'solid') => ({
    type: 'line', name, data, connectNulls: false, symbolSize: 7, lineStyle: { type }
  });

  window.dashboardRecipes = {
    'comparison-trend': {
      category: 'Trends',
      title: 'Current and previous period',
      summary: 'Conversion rates are higher in the current week on days with observations. Wednesday has no current reading.',
      use: 'Comparable periods align by day in period and a gap is meaningful.',
      avoid: 'The periods cover different cohorts or incomplete data makes their results incomparable.',
      upstream: 'line-style',
      columns: ['Day in week', 'Current conversion rate%', 'Prior conversion rate%'],
      rows: [['Mon', 3.8, 3.2], ['Tue', 4.3, 3.6], ['Wed', null, 3.8], ['Thu', 4.1, 3.4], ['Fri', 4.6, 3.9], ['Sat', 4.8, 4.2], ['Sun', 4.5, 4.1]],
      option: rows => ({
        grid, legend: { selectedMode: false, top: 6, data: ['Current', 'Previous'] }, tooltip: axisTooltip,
        xAxis: category(column(rows, 0)),
        yAxis: { type: 'value', min: 0, axisLabel: { formatter: '{value}%' } },
        series: [line('Current', column(rows, 1)), line('Previous', column(rows, 2), 'dashed')]
      })
    },
    'ranked-bars': {
      category: 'Comparison',
      title: 'Ranked campaign orders',
      summary: 'Branded search generated 184 orders and Referral generated 57.',
      use: 'A shared unit and zero-based scale let the reader compare magnitudes across categories.',
      avoid: 'The reader needs several exact metrics per campaign. Use a sortable table.',
      upstream: 'bar-y-category',
      columns: ['Campaign', 'Orders'],
      rows: [['Branded search', 184], ['Email', 143], ['Partner', 96], ['Referral', 57]],
      option: rows => ({
        grid: { ...grid, top: 24, left: 8, right: 45 }, tooltip: axisTooltip,
        xAxis: { type: 'value', min: 0, splitNumber: 4 },
        yAxis: { ...category(column(rows, 0)), inverse: true },
        series: [{ type: 'bar', data: column(rows, 1), label: { show: true, position: 'right' }, barMaxWidth: 22 }]
      })
    },
    'channel-mix': {
      category: 'Composition',
      title: 'Share of sessions by channel',
      summary: 'Four mutually exclusive channels account for 400 sample sessions. Search contributes 160.',
      use: 'The whole is known and every nonnegative observation belongs to one slice.',
      avoid: 'Tags overlap or the task is precise ranking. Use ranked bars or a table.',
      upstream: 'pie-doughnut',
      columns: ['Channel', 'Sessions'],
      rows: [['Search', 160], ['Direct', 110], ['Email', 85], ['Referral', 45]],
      option: rows => ({
        legend: { selectedMode: false, bottom: 0 },
        tooltip: { trigger: 'item', confine: true },
        series: [{
          type: 'pie', radius: ['41%', '60%'], center: ['50%', '46%'],
          label: { show: false },
          data: rows.map(([name, value]) => ({ name, value }))
        }]
      })
    },
    'change-in-mix': {
      category: 'Composition',
      title: 'Channel share by month',
      summary: 'Search share fell from 55% to 43%, while Email increased from 20% to 31%.',
      use: 'A 100% stack shows composition change when all categories and totals are defined.',
      avoid: 'The decision depends on absolute volume. Show raw counts or a separate total.',
      upstream: 'bar-stack-normalization',
      columns: ['Month', 'Search%', 'Direct%', 'Email%'],
      rows: [['Jan', 55, 25, 20], ['Feb', 51, 26, 23], ['Mar', 47, 24, 29], ['Apr', 43, 26, 31]],
      option: rows => ({
        grid, legend: { selectedMode: false, top: 6 }, tooltip: axisTooltip, xAxis: category(column(rows, 0)), yAxis: percentage,
        series: ['Search', 'Direct', 'Email'].map((name, i) => ({
          type: 'bar', stack: 'share', name, data: column(rows, i + 1), barMaxWidth: 48
        }))
      })
    },
    'hour-heatmap': {
      category: 'Distribution',
      title: 'Orders by weekday and hour',
      summary: 'Orders are highest on Thursday and Friday afternoons in the sample grid.',
      use: 'Two ordered dimensions and a complete grid let readers spot concentrations.',
      avoid: 'A single category ranking answers the question or unobserved cells would look like zero.',
      upstream: 'heatmap-cartesian',
      columns: ['Weekday', 'Hour', 'Orders'],
      rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].flatMap((day, i) =>
        ['09:00', '12:00', '15:00'].map((hour, j) => [day, hour, [[2, 4, 3], [5, 6, 7], [3, 5, 6], [4, 9, 13], [4, 10, 14]][i][j]])),
      option: rows => {
        const days = [...new Set(column(rows, 0))];
        const hours = [...new Set(column(rows, 1))];
        return {
          grid: { ...grid, top: 16, bottom: 72 }, xAxis: category(hours), yAxis: category(days),
          visualMap: { min: 0, max: 14, bottom: 0, left: 'center', orient: 'horizontal', text: ['14 orders', '0'], inRange: { color: ['#e2efff', '#175cd3'] } },
          tooltip: { confine: true, formatter: params => `${days[params.value[1]]} ${hours[params.value[0]]}: ${params.value[2]} orders` },
          series: [{ type: 'heatmap', data: rows.map(([day, hour, orders]) => [hours.indexOf(hour), days.indexOf(day), orders]) }]
        };
      }
    },
    'checkout-funnel': {
      category: 'Flow',
      title: 'Checkout progression',
      summary: 'Of the same 500 checkout sessions, 300 reached payment and 180 completed an order.',
      use: 'Stages follow the same cohort in order and the denominator is stable.',
      avoid: 'The source supplies independent event totals. Compare those totals in a table or bars.',
      upstream: 'funnel',
      columns: ['Stage', 'Sessions', 'Share of start%'],
      rows: [['Started', 500, 100], ['Shipping', 400, 80], ['Payment', 300, 60], ['Completed', 180, 36]],
      option: rows => ({
        series: [{
          type: 'funnel', left: '8%', width: '57%', top: 25, bottom: 25,
          min: 0, max: 100, minSize: '0%', maxSize: '100%', sort: 'none', gap: 4,
          label: { position: 'right', color: '#10243a', formatter: '{b} {c}%' },
          labelLine: { length: 12, lineStyle: { color: '#53667c' } },
          itemStyle: { color: dot },
          tooltip: { valueFormatter: value => value + '%' },
          data: rows.map(([name, , value]) => ({ name, value }))
        }]
      })
    },
    'latency-distribution': {
      category: 'Distribution',
      title: 'Latency distribution',
      summary: 'Six equal-width bins show where 80 requests fall. Most took 200–399 ms.',
      use: 'The shape of an underlying numerical distribution matters, and bin edges are explicit.',
      avoid: 'The values are ordered categories, not numerical intervals. Use a column chart.',
      upstream: 'bar-histogram',
      columns: ['Latency band (ms)', 'Requests'],
      rows: [['0–99', 3], ['100–199', 13], ['200–299', 25], ['300–399', 21], ['400–499', 12], ['500–599', 6]],
      option: rows => ({
        grid: { ...grid, top: 18, bottom: 34 }, tooltip: axisTooltip,
        xAxis: { ...category(column(rows, 0)), axisLabel: { rotate: small() ? 30 : 0, interval: 0 } },
        yAxis: { type: 'value', min: 0 },
        series: [{ type: 'bar', barWidth: '99%', data: column(rows, 1), itemStyle: { borderColor: '#fff', borderWidth: 1 } }]
      })
    },
    'paired-observations': {
      category: 'Distribution',
      title: 'Campaign spend and orders',
      summary: 'The sample shows paired campaign spend and order counts. It does not establish causation.',
      use: 'Each point names a record with two measured numeric variables.',
      avoid: 'The reader only needs an ordered list, or the two measures cannot be paired at the same grain.',
      upstream: 'scatter-simple',
      columns: ['Campaign', 'Spend ($)', 'Orders'],
      rows: [['A', 200, 18], ['B', 350, 31], ['C', 470, 37], ['D', 550, 28], ['E', 790, 53], ['F', 900, 62]],
      option: rows => ({
        grid: { ...grid, top: 25, bottom: 44 },
        xAxis: { type: 'value', name: 'Spend ($)', nameLocation: 'middle', nameGap: 30 },
        yAxis: { type: 'value', name: 'Orders', nameGap: 8 },
        tooltip: { confine: true, formatter: ({ data }) => `${data[2]}: $${data[0]}, ${data[1]} orders` },
        series: [{ type: 'scatter', symbolSize: 12, data: rows.map(([name, x, y]) => [x, y, name]) }]
      })
    },
    'stage-flow': {
      category: 'Flow',
      title: 'Orders by route and queue',
      summary: 'Measured transitions link order intake to the fulfillment queue. Express intake splits between two queues.',
      use: 'Edges describe actual counts between stages with comparable units.',
      avoid: 'Separate marginal counts are the only data. They cannot establish links.',
      upstream: 'sankey-simple',
      columns: ['Intake route', 'Queue', 'Orders'],
      rows: [['Standard', 'Warehouse', 90], ['Standard', 'Partner', 35], ['Express', 'Warehouse', 25], ['Express', 'Priority', 70]],
      option: rows => {
        const names = [...new Set(rows.flatMap(row => row.slice(0, 2)))];
        return {
          tooltip: { trigger: 'item', confine: true },
          series: [{
            type: 'sankey', left: 10, right: 78, top: 22, bottom: 22,
            data: names.map((name, i) => ({ name, itemStyle: { color: ['#175cd3', '#087f79', '#775ac6', '#a45412', '#53667c'][i] } })),
            links: rows.map(([source, target, value]) => ({ source, target, value })),
            lineStyle: { color: 'source', opacity: .42 }
          }]
        };
      }
    },
    'period-waterfall': {
      category: 'Comparison',
      title: 'Revenue change by driver',
      summary: 'Sample revenue increased from $400K to $480K. New sales and expansion outweighed churn.',
      use: 'Signed additive movements reconcile a known opening and closing amount.',
      avoid: 'Drivers overlap or cannot reconcile. For a running balance below zero, use a custom signed interval series instead of this transparent-base stack.',
      upstream: 'bar-waterfall',
      columns: ['Step', 'Amount ($K)'],
      rows: [['Start', 400], ['New sales', 85], ['Expansion', 25], ['Churn', -30], ['End', 480]],
      option: rows => {
        let balance = 0;
        const shifts = rows.map(([, value], i) => {
          if (i === 0 || i === rows.length - 1) {
            balance = value;
            return { base: 0, height: value, color: '#53667c' };
          }
          const previous = balance;
          balance += value;
          return { base: Math.min(balance, previous), height: Math.abs(value), color: value < 0 ? '#ad4053' : '#087f79' };
        });
        return {
          grid: { ...grid, top: 20 }, xAxis: { ...category(column(rows, 0)), axisLabel: { interval: 0, rotate: small() ? 23 : 0 } },
          yAxis: { type: 'value', axisLabel: { formatter: '${value}K' } },
          tooltip: { confine: true, formatter: ({ dataIndex }) => `${rows[dataIndex][0]}: ${rows[dataIndex][1]}K USD` },
          series: [
            { type: 'bar', stack: 'balance', silent: true, tooltip: { show: false }, itemStyle: { color: 'transparent' }, data: shifts.map(step => step.base) },
            { type: 'bar', stack: 'balance', data: shifts.map(step => ({ value: step.height, itemStyle: { color: step.color } })) }
          ]
        };
      }
    },
    'grouped-bars': {
      category: 'Comparison',
      title: 'Orders by channel and period',
      summary: 'Orders rose in Search and Email. Direct was flat.',
      use: 'A few series share a common unit and each group needs a side-by-side comparison.',
      avoid: 'Many overlapping categories would crowd the groups. Use small multiples or an exact table.',
      upstream: 'bar1',
      columns: ['Channel', 'Current orders', 'Prior orders'],
      rows: [['Search', 84, 65], ['Email', 61, 42], ['Direct', 54, 54]],
      option: rows => ({
        grid, legend: { selectedMode: false, top: 6 }, tooltip: axisTooltip,
        xAxis: category(column(rows, 0)), yAxis: { type: 'value', min: 0 },
        series: ['Current', 'Previous'].map((name, i) => ({
          type: 'bar', name, data: column(rows, i + 1), barMaxWidth: 30
        }))
      })
    },
    'latency-quantiles': {
      category: 'Distribution',
      title: 'Response time by service',
      summary: 'The checkout service has the highest median response time and the widest middle half.',
      use: 'Each group has a meaningful sample, with defined quartiles and clearly labeled whiskers.',
      avoid: 'Groups have very few observations or the distribution shape is the main question. Use dots or a histogram.',
      upstream: 'boxplot-multi',
      columns: ['Service', 'Min (ms)', 'Q1 (ms)', 'Median (ms)', 'Q3 (ms)', 'Max (ms)'],
      rows: [['Search', 70, 106, 120, 152, 225], ['Pricing', 75, 115, 145, 186, 260], ['Checkout', 100, 145, 202, 278, 375]],
      option: rows => ({
        grid: { ...grid, top: 22 }, xAxis: category(column(rows, 0)),
        yAxis: { type: 'value', min: 0, axisLabel: { formatter: '{value} ms' } },
        series: [{ type: 'boxplot', data: rows.map(row => row.slice(1)), itemStyle: { color: '#e2efff', borderColor: dot } }]
      })
    },
    'budget-treemap': {
      category: 'Composition',
      title: 'Spend across two departments',
      summary: 'Infrastructure represents the largest component of the $1,000 sample budget.',
      use: 'Nonnegative totals add up through a meaningful hierarchy.',
      avoid: 'Exact differences between categories drive a decision. Use aligned bars or exact rows.',
      upstream: 'treemap-simple',
      columns: ['Department', 'Category', 'Spend ($)'],
      rows: [['Product', 'Infrastructure', 380], ['Product', 'Research', 220], ['Operations', 'Support', 240], ['Operations', 'Tools', 160]],
      option: rows => ({
        series: [{
          type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false },
          left: 4, right: 4, top: 6, bottom: 8, upperLabel: { show: true, height: 24 },
          levels: [
            { itemStyle: { borderWidth: 2, gapWidth: 2, borderColor: '#fff' } },
            { itemStyle: { borderWidth: 3, gapWidth: 2, borderColor: '#fff' } }
          ],
          data: [...new Set(column(rows, 0))].map(name => ({
            name, children: rows.filter(row => row[0] === name).map(([, leaf, value]) => ({ name: leaf, value }))
          }))
        }]
      })
    },
    'price-range': {
      category: 'Trends',
      title: 'Daily open, high, low, and close',
      summary: 'Friday closed highest, while Thursday had the largest intraday range.',
      use: 'Each ordered period has four distinct price fields and readers need the intraperiod range.',
      avoid: 'Only closing prices are available. Use a line for their movement.',
      upstream: 'candlestick-simple',
      columns: ['Day', 'Open ($)', 'High ($)', 'Low ($)', 'Close ($)'],
      rows: [['Mon', 100, 112, 96, 109], ['Tue', 109, 116, 105, 112], ['Wed', 112, 115, 104, 106], ['Thu', 106, 123, 101, 119], ['Fri', 119, 126, 113, 122]],
      option: rows => ({
        grid: { ...grid, top: 20 }, tooltip: axisTooltip,
        xAxis: category(column(rows, 0)),
        yAxis: { type: 'value', scale: true, axisLabel: { formatter: '${value}' } },
        series: [{
          type: 'candlestick', data: rows.map(([, open, high, low, close]) => [open, close, low, high]),
          itemStyle: { color: '#087f79', color0: '#ad4053', borderColor: '#087f79', borderColor0: '#ad4053' }
        }]
      })
    },
    'kpi-sparkline': {
      category: 'Trends',
      title: 'Orders with recent context',
      summary: '38 orders on Sunday. The seven-day series ranges from 21 to 38 orders.',
      use: 'A KPI needs a small companion showing the shape of recent movement.',
      avoid: 'The task requires axis values, a baseline, or a discrete point-by-point comparison.',
      upstream: 'line-simple',
      compact: true,
      columns: ['Day', 'Orders'],
      rows: [['Mon', 21], ['Tue', 26], ['Wed', 24], ['Thu', 32], ['Fri', 30], ['Sat', 36], ['Sun', 38]],
      option: rows => ({
        grid: { left: 8, right: 8, top: 24, bottom: 16 },
        tooltip: axisTooltip,
        xAxis: { ...category(column(rows, 0)), show: false },
        yAxis: { type: 'value', show: false, min: 0 },
        series: [{ ...line('Orders', column(rows, 1)), showSymbol: false }]
      })
    }
  };
})();
