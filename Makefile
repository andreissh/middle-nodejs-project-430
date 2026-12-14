install:
	npm ci

build:
	rm -rf public/assets public/index.html
	mkdir -p public
	cp -R node_modules/@hexlet/js-flight-booking-frontend/dist/. public/

start:
	PORT=$${PORT:-8080} node --env-file-if-exists=.env --import tsx/esm src/server.ts

lint:
	npm run lint

test:
	npm run test

contract:
	npx tsp compile contract
	mv contract/contract/openapi.yaml contract/openapi.yaml
	rm -rf contract/contract

.PHONY: install build start lint test contract
