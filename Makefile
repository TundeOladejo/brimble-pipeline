.PHONY: up down logs clean sample-tarball

## Bring up the full stack
up:
	docker compose up --build

## Bring up detached
up-d:
	docker compose up --build -d

## Tail logs
logs:
	docker compose logs -f

## Tear down (keeps volumes)
down:
	docker compose down

## Tear down + wipe volumes
clean:
	docker compose down -v

## Package the sample app as a tarball for upload testing
sample-tarball:
	tar -czf sample.tar.gz -C sample-app .
	@echo "Created sample.tar.gz — drag it into the UI upload tab"
