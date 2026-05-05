# Legal OS

Aplicación funcional para operación de cumplimiento en protección de datos:
- autenticación con JWT
- PostgreSQL persistente
- panel operativo
- consentimientos
- solicitudes de titulares
- actividades de tratamiento
- proveedores
- incidentes
- generación documental
- asistente interno de orientación

## Requisitos
- Docker y Docker Compose

## Ejecutar
```bash
cp .env.example .env
./start.sh
```

Abre `http://localhost:3001`

### Credenciales iniciales
- Email: `admin@legalos.local`
- Password: `Admin123!`

## Ejecutar sin Docker
Necesitas una instancia PostgreSQL disponible y configurar `DATABASE_URL` en `.env`.
Luego:
```bash
cd backend
npm install
node server.js
```

## Variables de entorno
Revisa `.env.example`.
Cambia al menos:
- `JWT_SECRET`
- `ADMIN_PASSWORD`
- `DATABASE_URL`

## Notas
- El frontend es estático servido por Express.
- La base se inicializa automáticamente al arrancar.
- El sistema crea el usuario administrador inicial solo si no existe ninguno.
