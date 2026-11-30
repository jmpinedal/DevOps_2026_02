// Prueba de estrés de la API Blacklist contra el despliegue LOCAL (Kubernetes / minikube).
//
// Requisito previo: port-forward del servicio al puerto 5000 local, por ejemplo:
//   kubectl --context blacklist port-forward svc/blacklist 5000:8000
//
// Uso:
//   TOKEN=<jwt> k6 run k6/blacklist-local.js
//   TOKEN=<jwt> BASE_URL=http://localhost:5000 k6 run k6/blacklist-local.js

import { buildOptions, readConfig, runIteration } from './lib/blacklist-estres.js';

const config = readConfig('http://localhost:5000');

export const options = buildOptions();

export default function () {
  runIteration(config);
}
