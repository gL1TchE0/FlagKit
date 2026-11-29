# syntax=docker/dockerfile:1
# FlagKit Java backend (Javalin). Build context = the project folder.
FROM maven:3-eclipse-temurin-21 AS build
WORKDIR /src
COPY backend/pom.xml ./
RUN --mount=type=cache,target=/root/.m2 mvn -q -B dependency:go-offline
COPY backend/src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -q -B package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY flags.schema.json ./
COPY --from=build /src/target/flagkit.jar ./
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json
EXPOSE 4000
CMD ["java", "-jar", "flagkit.jar"]
