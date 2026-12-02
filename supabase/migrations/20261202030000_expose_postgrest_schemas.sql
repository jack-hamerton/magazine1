alter role authenticator set pgrst.db_schemas = 'public, storage, graphql_public';

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
