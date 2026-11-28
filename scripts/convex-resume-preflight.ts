export type LocalPorts = { cloud: number; site: number };

export function parseResumeConfig(text: string, ports: LocalPorts) {
  const config = JSON.parse(text);
  if (!/^anonymous-[\w-]+$/.test(config.deploymentName) || config.ports?.cloud !== ports.cloud || config.ports?.site !== ports.site) {
    throw new Error('Refusing to attach unexpected deployment state.');
  }
  return config as { deploymentName: string };
}
