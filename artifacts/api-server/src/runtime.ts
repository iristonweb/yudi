/**
 * True when running on Vercel (serverless). Do not rely on `VERCEL` alone:
 * system env exposure can be disabled in project settings; `VERCEL_ENV` /
 * `VERCEL_URL` are still usually present.
 */
export function isVercelRuntime(): boolean {
  return (
    process.env["VERCEL"] === "1" ||
    Boolean(process.env["VERCEL_ENV"]) ||
    Boolean(process.env["VERCEL_URL"]) ||
    Boolean(process.env["VERCEL_REGION"]) ||
    Boolean(process.env["VERCEL_DEPLOYMENT_ID"]) ||
    Boolean(process.env["VERCEL_GIT_COMMIT_SHA"])
  );
}
