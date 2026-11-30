// Prueba de estrés de la API Blacklist contra el despliegue en AWS (ALB).
//
// ATENCIÓN: esta prueba escribe registros reales en la base de datos de AWS
// (RDS). Ejecutarla solo con autorización explícita.
//
// Uso:
//   TOKEN=<jwt> k6 run k6/blacklist-aws.js
//   TOKEN=<jwt> BASE_URL=http://<otro-alb> k6 run k6/blacklist-aws.js

import { buildOptions, readConfig, runIteration } from './lib/blacklist-estres.js';

const config = readConfig('http://alb-blacklist-1394473857.us-east-1.elb.amazonaws.com');

export const options = buildOptions();

export default function () {
  runIteration(config);
}
