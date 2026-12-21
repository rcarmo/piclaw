/** Required AOT image and server checks precede complete release publication. */
export function checkPublishSmokeGate(workflow: Record<string, any>): void {
  function require(value: unknown, message: string): asserts value {
    if (!value) throw new Error(message);
  }

  for (const arch of ["amd64", "arm64"]) {
    const job = workflow.jobs?.[`build-${arch}`];
    require(job && job["continue-on-error"] === undefined, `${arch} image job must be required.`);
    require(JSON.stringify(job.needs) === JSON.stringify(["resolve-runtime-versions"]),
      `${arch} image must run at the cheap release boundary before integration or AOT builds.`);
    const smoke = job.steps?.filter((step: Record<string, any>) => step.name === `Smoke test ${arch.toUpperCase()} image`);
    require(smoke?.length === 1, `${arch} must have exactly one image smoke step.`);
    const step = smoke[0];
    require(step["continue-on-error"] === undefined && step.if === undefined,
      `${arch} image smoke must propagate failures without conditional bypasses.`);
    require(step["timeout-minutes"] === 5 && step.env?.STATIC_TIMEOUT_SEC === "120" &&
      step.env?.HTTP_TIMEOUT_SEC === "180", `${arch} smoke time limits must remain unchanged.`);
    require(step.run?.replace(/\\\n\s*/g, "").trim() === 'make publish-smoke IMAGE_REF="${{ env.REGISTRY }}/${{ env.IMAGE_NAME }}@${{ steps.build.outputs.digest }}" ' +
      `PLATFORM="linux/${arch}" ` +
      'EXPECTED_PICLAW_VERSION="${{ needs.resolve-runtime-versions.outputs.piclaw_version }}" ' +
      'EXPECTED_RESTIC_VERSION="${{ needs.resolve-runtime-versions.outputs.restic_version }}" ' +
      'EXPECTED_DIP_VERSION="${{ needs.resolve-runtime-versions.outputs.dip_version }}" ' +
      'EXPECTED_BUN_VERSION="${{ needs.resolve-runtime-versions.outputs.bun_version }}"',
      `${arch} smoke must use the built digest, AOT Piclaw, Restic and pinned dip.`);
  }

  const integration = workflow.jobs?.integration;
  require(JSON.stringify(integration?.needs) === JSON.stringify(["resolve-runtime-versions", "build-amd64", "build-arm64"]) &&
    integration.if === undefined && integration["continue-on-error"] === undefined,
    "Integration must start only after both image builds and smokes pass.");
  const merge = workflow.jobs?.merge;
  require(JSON.stringify(merge?.needs) === JSON.stringify(["build-amd64", "build-arm64", "build-aot-artifacts"]) &&
    merge.if === undefined && merge["continue-on-error"] === undefined,
    "Manifest publication must require both image jobs and all AOT targets to succeed.");
  const aot = workflow.jobs?.["build-aot-artifacts"];
  require(aot?.strategy?.matrix?.include?.length === 5 &&
    JSON.stringify(aot.needs) === JSON.stringify(["integration", "resolve-runtime-versions"]) &&
    aot.if === undefined && aot["continue-on-error"] === undefined,
    "All five server AOT targets must follow the cheap image and integration gates.");
  const assets = workflow.jobs?.["publish-release-assets"];
  require(assets?.needs?.includes("merge") && assets.needs.includes("build-aot-artifacts") &&
    assets.if?.replace(/\s/g, "") === "${{always()&&needs.merge.result=='success'&&needs.resolve-runtime-versions.result=='success'&&needs.build-aot-artifacts.result=='success'}}" &&
    assets["continue-on-error"] === undefined,
    "Complete-release assets must require successful images and all AOT qualifications.");
}
