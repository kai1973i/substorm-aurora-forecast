import { APP_BUILD, APP_BUILD_TITLE, APP_VERSION, APP_VERSION_LABEL } from "@/lib/app-version";

/** Visible app version and build ID; plain component usable in server and client pages. */
export default function AppVersion() {
  return (
    <p
      className="app-version"
      data-app-version={APP_VERSION}
      data-app-build={APP_BUILD}
      title={APP_BUILD_TITLE}
    >
      {APP_VERSION_LABEL}
    </p>
  );
}
