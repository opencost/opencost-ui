export function getAppBasePath(): string {
  const baseUrl = import.meta.env.BASE_URL || "/";

  if (baseUrl === "/") return "/";

  return `/${baseUrl.replace(/^\/+|\/+$/g, "")}/`;
}

export function appPath(path = ""): string {
  const basePath = getAppBasePath();
  const relativePath = path.replace(/^\/+/, "");

  return `${basePath}${relativePath}`;
}

export function appAssetPath(asset: string): string {
  return appPath(asset);
}

export function appUrl(path = ""): string {
  if (typeof window === "undefined") return appPath(path);

  const url = new URL(appPath(path), window.location.origin);
  return url.toString();
}
