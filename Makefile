.PHONY: test lint build check

test:
	npm test

lint:
	npm run lint

build:
	npm run build

check: test lint build
