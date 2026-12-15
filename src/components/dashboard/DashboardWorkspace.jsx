import { useId } from 'react';
import { ArrowUpRight } from 'lucide-react';
import './dashboardWorkspace.css';

export function DashboardWorkspace({ title, context, controls, actions, children, tour = false }) {
  const headingId = useId();

  return (
    <div className="dashboard-workspace">
      <section className="dashboard-workspace__header" aria-labelledby={headingId} data-tour={tour ? 'dash-role-banner' : undefined}>
        <div>
          <h2 id={headingId}>{title}</h2>
          {context && <p>{context}</p>}
        </div>
        {(controls || actions) && (
          <div className="dashboard-workspace__header-tools">
            {controls}
            {actions}
          </div>
        )}
      </section>
      {children}
    </div>
  );
}

export function DashboardAction({ children, onClick, primary = false }) {
  return (
    <button type="button" className={primary ? 'dashboard-action dashboard-action--primary' : 'dashboard-action'} onClick={onClick}>
      {children}
    </button>
  );
}

export function DashboardMetricStrip({ label, metrics, tour = false }) {
  return (
    <ul className="dashboard-metrics" aria-label={label} data-tour={tour ? 'dash-role-kpi' : undefined}>
      {metrics.map(({ label, value, detail, tone = 'neutral', onClick }) => {
        const contents = (
          <>
            <span className="dashboard-metric__label">{label}</span>
            <strong className="dashboard-metric__value">{value}</strong>
            {detail && <span className="dashboard-metric__detail">{detail}</span>}
          </>
        );

        return (
          <li key={label} className="dashboard-metric" data-tone={tone}>
            {onClick ? (
              <button type="button" className="dashboard-metric__body dashboard-metric__button" onClick={onClick}>
                {contents}
                <ArrowUpRight size={15} className="dashboard-metric__arrow" aria-hidden="true" />
              </button>
            ) : <div className="dashboard-metric__body">{contents}</div>}
          </li>
        );
      })}
    </ul>
  );
}

export function DashboardPanel({ title, description, action, children, className = '' }) {
  const headingId = useId();

  return (
    <section className={`dashboard-panel ${className}`} aria-labelledby={headingId}>
      <div className="dashboard-panel__heading">
        <div>
          <h3 id={headingId}>{title}</h3>
          {description && <p>{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function DashboardMessage({ children, loading = false, error = false }) {
  const role = error ? 'alert' : loading ? 'status' : undefined;
  return <p className="dashboard-message" role={role}>{children}</p>;
}
