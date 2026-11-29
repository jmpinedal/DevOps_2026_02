# Blacklist Service

Microservicio REST para gestionar la lista negra global de emails de la organización.
Stack: Python, Flask, Flask-SQLAlchemy, Flask-RESTful, Flask-Marshmallow, Flask-JWT-Extended, Werkzeug y PostgreSQL.

## Endpoints

Todas las rutas requieren `Authorization: Bearer <token>`.

### `POST /blacklists`

Agrega un email a la lista negra global.

```json
{
  "email": "spam@example.com",
  "app_uuid": "3fa85f64-5717-4562-b3fc-2c963f66afa6",
  "blocked_reason": "phishing"
}
```

- `email` (obligatorio): email válido, máximo 254 caracteres.
- `app_uuid` (obligatorio): UUID de la aplicación cliente.
- `blocked_reason` (opcional): motivo, máximo 255 caracteres.

Respuestas:

| Código | Significado |
|--------|-------------|
| 201 | Email agregado. `{"message": "..."}` |
| 400 | Datos inválidos. `{"message": {campo: [errores]}}` |
| 401 | Token ausente o inválido. |
| 409 | El email ya estaba en la lista negra. |

La IP de origen y la fecha/hora de la solicitud se guardan automáticamente.

### `GET /blacklists/<email>`

Indica si el email está en la lista negra y el motivo.

```json
{
  "email": "spam@example.com",
  "is_blacklisted": true,
  "blocked_reason": "phishing"
}
```

Si el email no está, responde 200 con `is_blacklisted: false` y `blocked_reason: null`.

### `GET /health`

Verificación de estado para el PaaS. No requiere token.

## Reglas de negocio

- Los emails se guardan y consultan en minúsculas, para que `Juan@Mail.com` y `juan@mail.com` sean el mismo registro.
- Cada email aparece una sola vez en la lista negra (restricción `UNIQUE`).

## Configuración

| Variable | Obligatoria | Descripción |
|----------|-------------|-------------|
| `JWT_SECRET_KEY` | Sí | Secreto para firmar los tokens. Usar al menos 32 caracteres aleatorios. |
| `DATABASE_URL` | No | URL de PostgreSQL. Por defecto `postgresql+psycopg2://blacklist:blacklist@localhost:5432/blacklist`. |
| `TRUST_PROXY_HEADERS` | No | `true` solo si la app está detrás de un proxy de confianza que añade `X-Forwarded-For`. Por defecto `false`. |
| `NEW_RELIC_LICENSE_KEY` | Para monitorear | Llave de licencia de New Relic. Nunca va en el repo (en AWS se lee de Secrets Manager). Sin ella la app funciona, pero no envía datos. |
| `NEW_RELIC_APP_NAME` | No | Nombre de la aplicación en New Relic. Por defecto `Blacklist Service`, definido en `newrelic.ini`. |

## Ejecución local

```bash
cd blacklist-service
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

export FLASK_APP=wsgi.py
export JWT_SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')"
export DATABASE_URL=postgresql+psycopg2://blacklist:blacklist@localhost:5432/blacklist

.venv/bin/flask init-db          # crea las tablas
.venv/bin/flask run --port 5000
```

Un PostgreSQL local rápido con Docker:

```bash
docker run -d --name blacklist-pg -p 5432:5432 \
  -e POSTGRES_USER=blacklist -e POSTGRES_PASSWORD=blacklist -e POSTGRES_DB=blacklist \
  postgres:16-alpine
```

### Token estático

El token no expira y se genera a partir de `JWT_SECRET_KEY`:

```bash
TOKEN=$(.venv/bin/flask create-token)
curl -X POST localhost:5000/blacklists \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"email":"spam@example.com","app_uuid":"3fa85f64-5717-4562-b3fc-2c963f66afa6","blocked_reason":"phishing"}'
```

## Pruebas

```bash
.venv/bin/python -m pytest -q
```

Las pruebas usan SQLite en memoria, así que no necesitan PostgreSQL.

## Monitoreo con New Relic

El servicio usa el agente de New Relic para Python (`newrelic` en `requirements.txt`), configurado en `newrelic.ini`.
La imagen arranca gunicorn a través del agente: `newrelic-admin run-program gunicorn ...` (ver `Dockerfile`).

Para que los datos lleguen a New Relic solo hace falta definir la llave de licencia como variable de entorno:

```bash
export NEW_RELIC_LICENSE_KEY="<llave de licencia>"
export NEW_RELIC_APP_NAME="Blacklist Service (desarrollo)"   # opcional, para distinguir ambientes
```

Con Docker, probando contra un PostgreSQL local (el agente muestra la actividad de la base de datos):

```bash
docker network create blacklist-net
docker run -d --name blacklist-pg --network blacklist-net \
  -e POSTGRES_USER=blacklist -e POSTGRES_PASSWORD=blacklist -e POSTGRES_DB=blacklist \
  postgres:16-alpine

docker build -t blacklist-service blacklist-service
docker run --rm --name blacklist --network blacklist-net -p 8000:8000 \
  -e JWT_SECRET_KEY="$(python3 -c 'import secrets; print(secrets.token_urlsafe(48))')" \
  -e DATABASE_URL=postgresql+psycopg2://blacklist:blacklist@blacklist-pg:5432/blacklist \
  -e NEW_RELIC_LICENSE_KEY \
  -e NEW_RELIC_APP_NAME="Blacklist Service (desarrollo)" \
  blacklist-service
```

La aplicación aparece en New Relic, en *APM & Services*, unos minutos después de recibir las primeras peticiones.
En AWS Fargate la llave se pasa como secreto de la task definition (`deploy/taskdef.json`), igual que `RDS_PASSWORD` y `JWT_SECRET_KEY`.
