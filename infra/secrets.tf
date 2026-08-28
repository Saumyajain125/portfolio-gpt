/**
 * Anything sensitive reaches a container through the task definition's `secrets`
 * block, never `environment` — the latter is readable by anyone holding
 * ecs:DescribeTaskDefinition.
 *
 * The RSA keypair is deliberately NOT generated here. Terraform would keep the
 * private key in state forever, and rotating it would mean a state edit. It is
 * created out of band and only referenced, so state holds a pointer rather than
 * the key:
 *
 *   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out priv.pem
 *   openssl pkey -in priv.pem -pubout -out pub.pem
 *   aws secretsmanager create-secret --name portfolio-gpt/password-private-key \
 *     --secret-string file://priv.pem
 *   aws secretsmanager create-secret --name portfolio-gpt/password-public-key \
 *     --secret-string file://pub.pem
 *
 * The API refuses to boot under NODE_ENV=production without both: the fallback
 * keypair is per-process, so a browser that fetched the public key from one task
 * would get "Could not read the encrypted password" from another.
 */

resource "aws_secretsmanager_secret" "database_url" {
  name                    = "${local.name}/database-url"
  recovery_window_in_days = 0 # let a destroyed stack be rebuilt under the same name
}

resource "aws_secretsmanager_secret_version" "database_url" {
  secret_id = aws_secretsmanager_secret.database_url.id
  secret_string = format(
    "postgres://%s:%s@%s/%s",
    aws_db_instance.main.username,
    random_password.db.result,
    aws_db_instance.main.endpoint,
    aws_db_instance.main.db_name,
  )
}

data "aws_secretsmanager_secret" "password_private_key" {
  name = "${local.name}/password-private-key"
}

data "aws_secretsmanager_secret" "password_public_key" {
  name = "${local.name}/password-public-key"
}
