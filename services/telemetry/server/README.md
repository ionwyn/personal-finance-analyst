# Running it on a server

On your own computer, the platform only works while the computer is on, and the deployed app can't reach it. On a server
it collects events as they happen. These steps use Oracle's free server, but any Ubuntu 24.04 machine with 6 GB of memory
will do.

Oracle's Always Free account includes 2 Arm cores, 12 GB of memory, 200 GB of disk and 20 GB of file storage. As long as
you don't upgrade the account, it can't charge you.

## 1. Make the server

1. Sign up at [oracle.com/cloud/free](https://www.oracle.com/cloud/free/). Pick a home region near where the app runs. It
   can't be changed later, and free servers only run there.
2. Go to **Compute → Instances → Create instance** and choose:
   - **Image:** Canonical Ubuntu 24.04
   - **Shape:** Ampere, `VM.Standard.A1.Flex`, with 2 OCPUs and 6 GB. More is free, but see
     [Looking after it](#looking-after-it)
   - **Network:** a new network with a public subnet, and a public IPv4 address
   - **SSH key:** your own public key
3. If it says "Out of host capacity", all free servers in that region are taken. Try another availability domain, or try
   again later.
4. Open the subnet's security list. Add an ingress rule for TCP port 443 from `0.0.0.0/0`. Then change the rule for
   port 22 so that only your own address can sign in.

## 2. Give it a name

Add an A record that points to the server's public address, such as `telemetry.example.com`. Without a domain of your
own, a free name from a service such as DuckDNS works too. HTTPS needs one.

## 3. Install

```bash
ssh ubuntu@telemetry.example.com
git clone <address of this repository> app
sudo ./app/services/telemetry/server/install.sh telemetry.example.com
```

This installs Docker, makes new passwords, and starts everything, Flink included. It takes a few minutes. If you mistyped
the name, run it again with the right one. Then open
`https://telemetry.example.com/health`, which should say `{"ok":true}`. The certificate can take a minute.

## 4. Connect the app

```bash
sudo grep ^TELEMETRY_GATEWAY app/services/telemetry/.env
```

Add those two values to the app's production environment variables and deploy it again. Events that were waiting are sent
once a day, and new ones within seconds.

If an earlier copy of the platform already collected some events, send everything again. Put the same two values and the
production `DATABASE_URL` in the `.env` on your computer, then run:

```bash
npm run telemetry:drain -- --all
```

## 5. Back up

The app keeps every event for as long as the platform does, so only the daily totals can be lost. A backup is one small
file a week, with nothing in it about any one person.

1. In Oracle, go to **Storage → Buckets** and create a bucket. Leave it private.
2. In the bucket, create a **pre-authenticated request** for the whole bucket. Choose **Permit object writes**, which lets
   the server add files but not read them, and a date a few years away.
3. Oracle shows its address once. On the server, put it between the quotes of `BACKUP_URL` in `services/telemetry/.env`, using `sudo nano`.
4. Try it with `sudo ./server/backup.sh`, from `services/telemetry`. After that it runs every week by itself.

## If the server is lost

While it's gone, events wait in the app's database and the dashboards say they can't be reached. To start again:

1. Do steps 1 to 4 on a new server.
2. Put the totals back with `sudo ./server/restore.sh daily-2027-01-04.csv.gz`, using your newest backup.
3. Run `npm run telemetry:drain -- --all`, as in step 4.

Only **Right now** starts empty, because it's about the present.

## Looking after it

- **Update** with `git pull`, then run `install.sh` again. It keeps the data and the passwords. Events wait while parts restart.
- **Ubuntu** installs its own security updates. They include Docker.
- **After a restart**, everything comes back by itself.
- **Is it healthy?** See **Admin → Behaviour → Pipeline**, or run `sudo docker compose ps` in `services/telemetry`.
- **Made-up people** can go here too. Put `TELEMETRY_GATEWAY_URL` and `TELEMETRY_SIMULATOR_KEY` from the server in front of
  `npm run telemetry:simulate` on your computer.
- **Oracle may take back idle servers.** One is idle if processor, network and memory all stay under 20% for a week. The
  platform uses about 1.5 GB after a start and more with time, so 6 GB of memory keeps it above that, and 12 GB may not.

## What's exposed

Only port 443. Caddy handles HTTPS there and passes on `/health` and `/v1`, and the gateway refuses anything under `/v1` that
isn't signed with the app's key. The queue, the databases and Flink have no port outside Docker.

## When it outgrows this

One server is one point of failure, and 2 cores have a limit. Each part speaks a common protocol, so it can move alone,
usually by changing an address:

| Part       | On AWS, for example                                | Free there? |
| ---------- | -------------------------------------------------- | ----------- |
| Redpanda   | Amazon MSK, which is Kafka                         | No          |
| Flink      | Managed Service for Apache Flink                   | No          |
| Valkey     | ElastiCache                                        | No          |
| ClickHouse | ClickHouse Cloud, or several servers of your own   | No          |
| Gateway    | Any container service, with several copies running | No          |
