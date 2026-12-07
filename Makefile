.PHONY: test lint build check vectors map

test:
	npm test

lint:
	npm run lint

build:
	npm run build

check: test lint build

vectors:
	npm run vectors

map:
	npm run map
