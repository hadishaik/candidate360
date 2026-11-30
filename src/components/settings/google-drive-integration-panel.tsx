"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Spin, Tag } from "antd";
import { Cloud, RefreshCw } from "lucide-react";

type GoogleDriveStatus = {
  connected: boolean;
  accountEmail: string | null;
  status: "CONNECTED" | "REAUTH_REQUIRED" | "DISCONNECTED";
  connectedAt: string | null;
};

const CALLBACK_MESSAGES: Record<string, string> = {
  connected: "Google Drive was connected successfully.",
  cancelled: "Google Drive authorization was cancelled.",
  invalid_state: "Authorization expired or was invalid. Please connect again.",
  account_conflict:
    "A different Google account is already connected to this tenant. Disconnect it before replacing the account.",
  error:
    "Google Drive connection failed. Please check your server logs and try again.",
};

export function GoogleDriveIntegrationPanel() {
  const [data, setData] = useState<GoogleDriveStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/integrations/google-drive", {
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to load Google Drive status.");
      }

      setData(result);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to load Google Drive status.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/integrations/google-drive", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load Google Drive status.");
        return result as GoogleDriveStatus;
      })
      .then((result) => { if (active) { setData(result); setError(""); } })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Unable to load Google Drive status."); })
      .finally(() => { if (active) setLoading(false); });

    const url = new URL(window.location.href);
    const callbackStatus = url.searchParams.get("googleDrive");
    if (callbackStatus) {
      Promise.resolve().then(() => {
        if (active) setNotice(CALLBACK_MESSAGES[callbackStatus] || "Google Drive authorization completed.");
      });
      url.searchParams.delete("googleDrive");
      window.history.replaceState({}, "", url.toString());
    }
    return () => { active = false; };
  }, []);

  function connectGoogleDrive() {
    window.location.assign(new URL("/api/integrations/google-drive/connect", window.location.origin).toString());
  }

  const connected = data?.connected === true;

  return (
    <div className="max-w-3xl">
      <div className="mb-5">
        <h2 className="text-sm font-bold text-slate-900">
          Google Drive integration
        </h2>

        <p className="text-xs text-slate-500 mt-1">
          Connect your organization&apos;s Google account to distribute training
          recordings to enrolled candidates automatically.
        </p>
      </div>

      {notice && (
        <Alert
          className="mb-4"
          type="info"
          showIcon
          closable
          message={notice}
          onClose={() => setNotice("")}
        />
      )}

      {error && (
        <Alert className="mb-4" type="error" showIcon message={error} />
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50">
              <Cloud size={23} className="text-blue-600" />
            </div>

            <div>
              <div className="text-sm font-bold">Google Drive</div>

              <div className="text-xs text-slate-500 mt-1">
                Training recording storage and sharing
              </div>
            </div>
          </div>

          {loading ? (
            <Spin size="small" />
          ) : (
            <Tag
              color={
                data?.status === "CONNECTED"
                  ? "success"
                  : data?.status === "REAUTH_REQUIRED"
                    ? "warning"
                    : "default"
              }
            >
              {data?.status || "DISCONNECTED"}
            </Tag>
          )}
        </div>

        {connected && data && (
          <div className="mt-5 rounded-lg bg-slate-50 p-3">
            <div className="text-[10px] uppercase tracking-wide text-slate-500">
              Connected Google account
            </div>

            <div className="text-sm font-semibold mt-1">
              {data.accountEmail}
            </div>

            {data.connectedAt && (
              <div className="text-xs text-slate-500 mt-1">
                Connected on{" "}
                {new Date(data.connectedAt).toLocaleString("en-IN")}
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            type="primary"
            icon={<Cloud size={15} />}
            onClick={connectGoogleDrive}
            disabled={loading}
          >
            {connected ? "Reconnect Google Drive" : "Connect Google Drive"}
          </Button>

          <Button
            icon={<RefreshCw size={14} />}
            onClick={() => void loadStatus()}
            loading={loading}
          >
            Refresh status
          </Button>
        </div>
      </div>

      <Alert
        className="mt-4"
        type="info"
        showIcon
        title="Secure tenant-specific connection"
        description="Your Google OAuth refresh token is stored encrypted on the server. Candidate360 does not expose your Google credentials to the browser."
      />
    </div>
  );
}
