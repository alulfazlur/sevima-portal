-- Separate database for `npm test` (tests run TRUNCATE, so they must not use the main DB).
CREATE DATABASE sevima_test;
