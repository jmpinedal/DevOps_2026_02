// Escenario compartido de prueba de estrés para la API Blacklist (Entrega 1).
// Lo usan los puntos de entrada blacklist-local.js (Kubernetes/minikube) y blacklist-aws.js (ALB de AWS).
//
// Cada iteración recorre los mismos casos de la colección de Postman:
// alta de email, duplicado (409), validaciones (400), autenticación (401)
// y consultas de lista negra (200).
//
// Carga creciente de 1 a 10 usuarios concurrentes (VUs) durante 600 s (300 s rampa + 300 s meseta).

import http from 'k6/http';
import { check, sleep } from 'k6';

// Los códigos de respuesta esperados por las pruebas (400, 401, 409) no son fallos de red,
// así que no deben contarse en http_req_failed.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 400, 401, 409));

export function buildOptions() {
  return {
    scenarios: {
      blacklist_carga_creciente: {
        executor: 'ramping-vus',
        startVUs: 1,
        stages: [
          { duration: '300s', target: 10 },  // rampa: 1 → 10 VUs
          { duration: '300s', target: 10 },  // meseta: 10 VUs sostenidos
        ],
      },
    },
    thresholds: {
      checks: ['rate>0.99'],
      http_req_duration: ['p(95)<2000'],
    },
  };
}

// Lee BASE_URL y TOKEN de las variables de entorno. Se valida al cargar el script.
export function readConfig(defaultBaseUrl) {
  const token = __ENV.TOKEN;
  if (!token) {
    throw new Error('Debes definir la variable de entorno TOKEN (JWT estático de la API).');
  }
  const baseUrl = (__ENV.BASE_URL || defaultBaseUrl).replace(/\/+$/, '');
  return { baseUrl, token };
}

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function runIteration({ baseUrl, token }) {
  const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const jsonHeaders = { 'Content-Type': 'application/json' };

  const stamp = `${Date.now()}.${__VU}.${__ITER}.${Math.floor(Math.random() * 1e6)}`;
  const email = `qa.k6.${stamp}@example.com`;
  const appUuid = uuidv4();
  const reason = 'Spam reportado desde la prueba de carga k6';

  // ---- POST /blacklists ----

  // Alta exitosa
  let res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: email, app_uuid: appUuid, blocked_reason: reason }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (exito)' } }
  );
  check(res, { 'alta exitosa 201': (r) => r.status === 201 });

  // Duplicado: el mismo email ya está en la lista negra
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: email, app_uuid: appUuid, blocked_reason: 'duplicado' }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (409)' } }
  );
  check(res, {
    'duplicado 409': (r) => r.status === 409,
    'duplicado responde message': (r) => {
      try {
        const body = r.json();
        return typeof body.message === 'string' && body.message.includes(email);
      } catch (e) {
        return false;
      }
    },
  });

  // Alta sin motivo (campo opcional)
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: `qa.sinmotivo.${stamp}@example.com`, app_uuid: appUuid }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (sin motivo)' } }
  );
  check(res, { 'alta sin motivo 201': (r) => r.status === 201 });

  // Validaciones: sin email
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ app_uuid: appUuid, blocked_reason: 'sin email' }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (400 sin email)' } }
  );
  check(res, { 'sin email 400': (r) => r.status === 400 });

  // Validaciones: email con formato inválido
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: 'esto-no-es-un-email', app_uuid: appUuid }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (400 email invalido)' } }
  );
  check(res, { 'email invalido 400': (r) => r.status === 400 });

  // Validaciones: sin app_uuid
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: `qa.sin.uuid.${stamp}@example.com` }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (400 sin app_uuid)' } }
  );
  check(res, { 'sin app_uuid 400': (r) => r.status === 400 });

  // Validaciones: app_uuid que no es UUID
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: `qa.uuid.malo.${stamp}@example.com`, app_uuid: '123' }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (400 app_uuid invalido)' } }
  );
  check(res, { 'app_uuid invalido 400': (r) => r.status === 400 });

  // Validaciones: motivo de más de 255 caracteres
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({
      email: `qa.motivo.largo.${stamp}@example.com`,
      app_uuid: appUuid,
      blocked_reason: 'a'.repeat(256),
    }),
    { headers: authHeaders, tags: { name: 'POST /blacklists (400 motivo largo)' } }
  );
  check(res, { 'motivo largo 400': (r) => r.status === 400 });

  // Autenticación: sin token
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: `qa.sin.token.${stamp}@example.com`, app_uuid: appUuid }),
    { headers: jsonHeaders, tags: { name: 'POST /blacklists (401 sin token)' } }
  );
  check(res, { 'sin token 401': (r) => r.status === 401 });

  // Autenticación: token inválido
  res = http.post(
    `${baseUrl}/blacklists`,
    JSON.stringify({ email: `qa.token.malo.${stamp}@example.com`, app_uuid: appUuid }),
    {
      headers: { Authorization: 'Bearer token-invalido', 'Content-Type': 'application/json' },
      tags: { name: 'POST /blacklists (401 token invalido)' },
    }
  );
  check(res, { 'token invalido 401': (r) => r.status === 401 });

  // ---- GET /blacklists/{email} ----

  // Email que sí está en la lista negra
  res = http.get(`${baseUrl}/blacklists/${encodeURIComponent(email)}`, {
    headers: authHeaders,
    tags: { name: 'GET /blacklists/{email} (listado)' },
  });
  check(res, {
    'listado 200': (r) => r.status === 200,
    'listado is_blacklisted true': (r) => r.json('is_blacklisted') === true,
    'listado devuelve el motivo': (r) => r.json('blocked_reason') === reason,
  });

  // Consulta en mayúsculas (se normaliza a minúsculas)
  res = http.get(`${baseUrl}/blacklists/${encodeURIComponent(email.toUpperCase())}`, {
    headers: authHeaders,
    tags: { name: 'GET /blacklists/{email} (mayusculas)' },
  });
  check(res, {
    'mayusculas 200': (r) => r.status === 200,
    'mayusculas is_blacklisted true': (r) => r.json('is_blacklisted') === true,
  });

  // Email que no está en la lista negra
  res = http.get(`${baseUrl}/blacklists/${encodeURIComponent(`nolista.${stamp}@example.com`)}`, {
    headers: authHeaders,
    tags: { name: 'GET /blacklists/{email} (no listado)' },
  });
  check(res, {
    'no listado 200': (r) => r.status === 200,
    'no listado is_blacklisted false': (r) => r.json('is_blacklisted') === false,
  });

  // Autenticación: sin token
  res = http.get(`${baseUrl}/blacklists/${encodeURIComponent(email)}`, {
    tags: { name: 'GET /blacklists/{email} (401 sin token)' },
  });
  check(res, { 'GET sin token 401': (r) => r.status === 401 });

  // Autenticación: token inválido
  res = http.get(`${baseUrl}/blacklists/${encodeURIComponent(email)}`, {
    headers: { Authorization: 'Bearer token-invalido' },
    tags: { name: 'GET /blacklists/{email} (401 token invalido)' },
  });
  check(res, { 'GET token invalido 401': (r) => r.status === 401 });

  sleep(1);
}
