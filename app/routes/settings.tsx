import { useState } from "react";
import { CheckCircleOutlined, OpenInNew } from "@mui/icons-material";
import DashboardAppShell from "~/components/dashboard-app-shell";
import { useSettings } from "~/components/settings-context";
import { currencyCodes } from "~/constants/currencyCodes";
import { appAssetPath } from "~/lib/path";

export function meta() {
  return [
    { title: "OpenCost — Settings" },
    { name: "description", content: "Global settings for OpenCost" },
  ];
}

export default function SettingsPage() {
  const { defaultCurrency, setDefaultCurrency } = useSettings();
  const [saved, setSaved] = useState(false);
  const [pendingCurrency, setPendingCurrency] = useState(defaultCurrency);

  const isDirty = pendingCurrency !== defaultCurrency;

  const handleSave = () => {
    setDefaultCurrency(pendingCurrency);
    setSaved(true);
    window.setTimeout(() => setSaved(false), 2500);
  };

  return (
    <DashboardAppShell>
      <main className="min-h-screen" style={{ background: "var(--cds-background)" }}>
        <div className="mx-auto max-w-[800px] p-6">
          <div className="mb-6">
            <h1 className="v2-page-title">Settings</h1>
            <p className="m-0 mt-1 text-xs" style={{ color: "var(--cds-text-secondary)" }}>
              Global preferences applied across dashboards and reports.
            </p>
          </div>

          {/* Display section */}
          <section
            className="mb-4 overflow-hidden rounded border shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
            style={{
              background: "var(--cds-layer)",
              borderColor: "var(--cds-border-subtle)",
            }}
          >
            <div
              className="border-b px-5 py-3"
              style={{
                borderColor: "var(--cds-border-subtle)",
                background: "var(--cds-layer-02)",
              }}
            >
              <h2 className="v2-section-title">Display</h2>
            </div>
            <div className="px-5 py-5">
              <div className="max-w-[360px]">
                <label
                  className="mb-1.5 block text-xs font-semibold"
                  style={{ color: "var(--cds-text-secondary)" }}
                  htmlFor="settings-currency"
                >
                  Default Currency
                </label>
                <p className="mb-3 text-xs" style={{ color: "var(--cds-text-placeholder)" }}>
                  Used as the default currency when creating new reports and dashboards.
                </p>
                <select
                  id="settings-currency"
                  value={pendingCurrency}
                  onChange={(e) => setPendingCurrency(e.target.value)}
                  className="h-9 w-full rounded border px-2.5 text-xs focus:border-[var(--oc-accent)] focus:outline-none"
                  style={{
                    background: "var(--cds-layer)",
                    borderColor: "var(--cds-border-subtle)",
                    color: "var(--cds-text-primary)",
                  }}
                >
                  {currencyCodes.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>

              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  disabled={!isDirty}
                  onClick={handleSave}
                  className="oc-btn-primary inline-flex h-8 items-center gap-1.5 rounded bg-[var(--oc-accent)] px-4 text-xs font-semibold text-white transition-colors hover:bg-[var(--oc-accent-hover)] disabled:cursor-not-allowed disabled:bg-[#c6c6c6]"
                >
                  Save changes
                </button>
                {saved ? (
                  <span className="inline-flex items-center gap-1 text-xs" style={{ color: "var(--cds-support-success)" }}>
                    <CheckCircleOutlined fontSize="small" />
                    Saved
                  </span>
                ) : null}
              </div>
            </div>
          </section>

          {/* About section */}
          <section
            className="overflow-hidden rounded border shadow-[0_1px_2px_rgba(0,0,0,0.08)]"
            style={{
              background: "var(--cds-layer)",
              borderColor: "var(--cds-border-subtle)",
            }}
          >
            <div
              className="border-b px-5 py-3"
              style={{
                borderColor: "var(--cds-border-subtle)",
                background: "var(--cds-layer-02)",
              }}
            >
              <h2 className="v2-section-title">About</h2>
            </div>
            <div className="px-5 py-5">
              <div className="flex items-center gap-3 mb-4">
                <img src={appAssetPath("logo.png")} alt="OpenCost" className="h-6 w-auto" />
              </div>
              <p className="m-0 mb-4 text-xs" style={{ color: "var(--cds-text-secondary)" }}>
                OpenCost is an open-source, vendor-neutral solution for measuring and allocating
                Kubernetes and cloud infrastructure costs in real time.
              </p>
              <div className="flex flex-col gap-2">
                 <a
                  href="https://www.opencost.io/docs"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                  style={{ color: "var(--cds-link-primary)" }}
                >
                  Documentation
                  <OpenInNew fontSize="inherit" className="ml-0.5" />
                </a>
                <a
                  href="https://github.com/opencost/opencost"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                  style={{ color: "var(--cds-link-primary)" }}
                >
                  GitHub — opencost/opencost
                  <OpenInNew fontSize="inherit" className="ml-0.5" />
                </a>
                <a
                  href="https://slack.cncf.io"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                  style={{ color: "var(--cds-link-primary)" }}
                >
                  CNCF Slack — #opencost
                  <OpenInNew fontSize="inherit" className="ml-0.5" />
                </a>
              </div>
            </div>
          </section>
        </div>
      </main>
    </DashboardAppShell>
  );
}
