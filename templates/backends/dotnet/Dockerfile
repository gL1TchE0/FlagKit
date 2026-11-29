# FlagKit .NET backend (ASP.NET Core). Build context = the project folder.
FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src
COPY backend/flagkit.csproj ./
RUN dotnet restore
COPY backend/ ./
RUN dotnet publish -c Release -o /out --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:9.0
WORKDIR /app
COPY flags.schema.json ./
COPY --from=build /out ./
ENV FLAGKIT_SCHEMA_PATH=/app/flags.schema.json DOTNET_NOLOGO=1
EXPOSE 4000
CMD ["dotnet", "flagkit.dll"]
