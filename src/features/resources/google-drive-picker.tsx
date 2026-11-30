"use client";

import { useState } from "react";
import { Alert, Button, Spin } from "antd";
import { Cloud, Film } from "lucide-react";

export type SelectedDriveRecording = {
  fileId: string;
  name: string;
  mimeType: string;
  webViewLink: string;
};

type GooglePickerDocument = Record<string, unknown>;

type GooglePickerResponse = Record<string, unknown>;

type GoogleDocsView = {
  setMimeTypes(mimeTypes: string): GoogleDocsView;
  setMode(mode: string): GoogleDocsView;
};

type GooglePickerInstance = {
  setVisible(visible: boolean): void;
};

type GooglePickerBuilder = {
  addView(view: GoogleDocsView): GooglePickerBuilder;
  setOAuthToken(token: string): GooglePickerBuilder;
  setDeveloperKey(key: string): GooglePickerBuilder;
  setAppId(appId: string): GooglePickerBuilder;
  setTitle(title: string): GooglePickerBuilder;
  setMaxItems(max: number): GooglePickerBuilder;
  setCallback(
    callback: (data: GooglePickerResponse) => void,
  ): GooglePickerBuilder;
  build(): GooglePickerInstance;
};

type GooglePickerNamespace = {
  PickerBuilder: new () => GooglePickerBuilder;
  DocsView: new (viewId: string) => GoogleDocsView;

  ViewId: {
    DOCS: string;
  };

  DocsViewMode: {
    LIST: string;
  };

  Action: {
    PICKED: string;
    CANCEL: string;
  };

  Response: {
    ACTION: string;
    DOCUMENTS: string;
  };

  Document: {
    ID: string;
    NAME: string;
    MIME_TYPE: string;
    URL: string;
  };
};

declare global {
  interface Window {
    gapi?: {
      load(library: string, callback: () => void): void;
    };

    google?: {
      picker?: GooglePickerNamespace;
    };
  }
}

const PICKER_SCRIPT_ID = "yi-google-api-loader";

const PICKER_SCRIPT_URL = "https://apis.google.com/js/api.js";

const RECORDING_MIME_TYPES = [
  "video/mp4",
  "video/mpeg",
  "video/quicktime",
  "video/x-msvideo",
  "video/x-ms-wmv",
  "video/x-flv",
  "video/webm",
  "video/3gpp",
].join(",");

// Avoid loading the Google API script more than once.
let pickerLibraryPromise: Promise<GooglePickerNamespace> | null = null;

function loadGoogleApiScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(
      PICKER_SCRIPT_ID,
    ) as HTMLScriptElement | null;

    if (existing) {
      if (existing.dataset.loaded === "true") {
        resolve();
        return;
      }

      existing.addEventListener("load", () => resolve(), {
        once: true,
      });

      existing.addEventListener(
        "error",
        () => reject(new Error("Google API script failed to load.")),
        { once: true },
      );

      return;
    }

    const script = document.createElement("script");

    script.id = PICKER_SCRIPT_ID;
    script.src = PICKER_SCRIPT_URL;
    script.async = true;
    script.defer = true;

    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };

    script.onerror = () => {
      script.remove();
      reject(new Error("Unable to load Google Picker library."));
    };

    document.head.appendChild(script);
  });
}

async function loadGooglePickerLibrary(): Promise<GooglePickerNamespace> {
  if (window.google?.picker) {
    return Promise.resolve(window.google.picker);
  }

  if (pickerLibraryPromise) {
    return pickerLibraryPromise;
  }

  pickerLibraryPromise = (async () => {
    await loadGoogleApiScript();

    if (!window.gapi) {
      throw new Error("Google API loader is unavailable.");
    }

    await new Promise<void>((resolve, reject) => {
      try {
        window.gapi!.load("picker", resolve);
      } catch {
        reject(new Error("Unable to initialize Google Picker."));
      }
    });

    const picker = window.google?.picker;

    if (!picker) {
      throw new Error("Google Picker library was not initialized.");
    }

    return picker;
  })();

  try {
    return await pickerLibraryPromise;
  } catch (error) {
    pickerLibraryPromise = null;
    throw error;
  }
}

type GooglePickerProps = {
  onSelect: (recording: SelectedDriveRecording) => void;
  disabled?: boolean;
};

export function GoogleDrivePicker({
  onSelect,
  disabled = false,
}: GooglePickerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function openPicker() {
    if (loading || disabled) return;

    setLoading(true);
    setError("");

    try {
      const apiKey = process.env.NEXT_PUBLIC_GOOGLE_PICKER_API_KEY;

      const projectNumber = process.env.NEXT_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER;

      if (!apiKey || !projectNumber) {
        throw new Error(
          "Google Picker is not configured. Check the public API key and project number.",
        );
      }

      // Obtain a temporary access token from our server.
      const tokenResponse = await fetch(
        "/api/integrations/google-drive/access-token",
        {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            Accept: "application/json",
          },
        },
      );

      const tokenData = await tokenResponse.json();

      if (!tokenResponse.ok || !tokenData.accessToken) {
        throw new Error(
          tokenData.error ||
            tokenData.message ||
            "Unable to authorize Google Drive.",
        );
      }

      // Load the Google Picker library.
      const picker = await loadGooglePickerLibrary();

      // Show video files only.
      const videoView = new picker.DocsView(picker.ViewId.DOCS)
        .setMimeTypes(RECORDING_MIME_TYPES)
        .setMode(picker.DocsViewMode.LIST);

      const pickerInstance = new picker.PickerBuilder()
        .addView(videoView)
        .setOAuthToken(tokenData.accessToken)
        .setDeveloperKey(apiKey)
        .setAppId(projectNumber)
        .setTitle("Select a training recording")
        .setMaxItems(1)
        .setCallback((response) => {
          const action = response[picker.Response.ACTION];

          if (action === picker.Action.CANCEL) {
            return;
          }

          if (action !== picker.Action.PICKED) {
            return;
          }

          const documents = response[picker.Response.DOCUMENTS] as
            | GooglePickerDocument[]
            | undefined;

          const selectedDocument = documents?.[0];

          if (!selectedDocument) {
            setError("No recording was selected.");
            return;
          }

          const fileId = selectedDocument[picker.Document.ID];

          const name = selectedDocument[picker.Document.NAME];

          const mimeType = selectedDocument[picker.Document.MIME_TYPE];

          const url = selectedDocument[picker.Document.URL];

          if (
            typeof fileId !== "string" ||
            typeof name !== "string" ||
            typeof mimeType !== "string"
          ) {
            setError("Google Drive returned incomplete recording information.");
            return;
          }

          if (!mimeType.startsWith("video/")) {
            setError("Please select a supported video recording.");
            return;
          }

          const webViewLink =
            typeof url === "string" && url.startsWith("https://")
              ? url
              : `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view`;

          onSelect({
            fileId,
            name,
            mimeType,
            webViewLink,
          });
        })
        .build();

      pickerInstance.setVisible(true);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to open Google Drive Picker.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {error && (
        <Alert
          type="error"
          showIcon
          closable
          title={error}
          onClose={() => setError("")}
        />
      )}

      <Button
        type="primary"
        icon={<Cloud size={16} />}
        loading={loading}
        disabled={disabled}
        onClick={() => void openPicker()}
      >
        {loading
          ? "Opening Google Drive..."
          : "Select recording from Google Drive"}
      </Button>

      <div className="flex items-center gap-2 text-xs text-slate-500">
        <Film size={14} />
        Select one video recording from your connected Drive.
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Spin size="small" />
          Preparing Google Drive Picker...
        </div>
      )}
    </div>
  );
}
