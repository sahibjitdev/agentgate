import HeatMap from '@uiw/react-heat-map';

export default function RiskHeatmap({ series = [] }) {
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 180 * 86_400_000);

  const normalized = Array.isArray(series)
    ? series.map((item) => ({
        date: item.date,
        count: Number(item.count) || 0,
      }))
    : [];

  return (
    <div className="card shadow-sm border-0">
      <div className="card-body">
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
          <div>
            <h2 className="h6 fw-semibold mb-0">Agent Activity & Risk Heatmap (Last 6 Months)</h2>
            <p className="text-muted small mb-0">
              Daily tool-call volume inspected by the deterministic firewall
            </p>
          </div>
          <span className="badge text-bg-light border text-secondary">
            {normalized.reduce((acc, row) => acc + row.count, 0)} logged events in window
          </span>
        </div>

        <div className="overflow-auto py-1">
          <HeatMap
            value={normalized}
            startDate={startDate}
            endDate={endDate}
            width={760}
            rectSize={13}
            space={3}
            legendCellSize={12}
            panelColors={{
              0: '#ebedf0',
              2: '#9be9a8',
              5: '#40c463',
              10: '#f59e0b',
              20: '#dc2626',
            }}
          />
        </div>
      </div>
    </div>
  );
}
