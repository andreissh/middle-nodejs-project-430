install:
	npm ci

build:
	rm -rf public/assets public/index.html
	mkdir -p public
	cp -R node_modules/@hexlet/js-flight-booking-frontend/dist/. public/

start:
	PORT=$${PORT:-8080} node --import tsx/esm --env-file=.env src/server.ts

lint:
	npm run lint

test:
	npm run test

contract:
	npx tsp compile contract
	move contract/contract/openapi.yaml contract/openapi.yaml
	rmdir /s /q contract/contract
