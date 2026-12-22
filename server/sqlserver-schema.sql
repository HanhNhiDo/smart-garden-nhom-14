IF DB_ID(N'smart_garden') IS NULL
    CREATE DATABASE [smart_garden];
GO

USE [smart_garden];
GO

IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.users (
        id bigint IDENTITY(1,1) PRIMARY KEY,
        username nvarchar(128) COLLATE Latin1_General_100_BIN2 NOT NULL UNIQUE,
        password_hash varchar(255) NOT NULL,
        role varchar(16) NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'))
    );
END;
GO
