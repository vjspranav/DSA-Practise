import { SSMClient, GetParameterCommand } from '@aws-sdk/client-ssm';

// Reads /dsa/<stage>/<name> from SSM with decryption and caches it for the life of the execution environment.
// Values are never logged.
export function createSecrets({ stage, client = new SSMClient({}) }) {
  const cache = new Map();
  return {
    get(name) {
      if (!cache.has(name)) {
        const p = client
          .send(new GetParameterCommand({ Name: `/dsa/${stage}/${name}`, WithDecryption: true }))
          .then((r) => r.Parameter.Value)
          .catch((e) => {
            cache.delete(name);
            throw e;
          });
        cache.set(name, p);
      }
      return cache.get(name);
    },
  };
}
