# 04 — First deployment runbook

Run from the repository root. Do not continue until the first two checks pass.

## 1. Confirm the AWS and Kubernetes target

```bash
aws eks update-kubeconfig --region eu-west-2 --name build-at-scale
kubectl config current-context
```

The context must contain:

```text
arn:aws:eks:eu-west-2:112232724683:cluster/build-at-scale
```

## 2. Wait for two Ready workers

```bash
kubectl get nodes
kubectl get nodes --no-headers | awk '$2 == "Ready" { count++ } END { print count+0 }'
```

Do not deploy until the second command prints:

```text
2
```

## 3. Confirm the existing ECR repositories

```bash
aws ecr describe-repositories \
  --region eu-west-2 \
  --repository-names build-at-scale-chat-service build-at-scale-frontend \
  --query 'repositories[].repositoryUri' \
  --output text
```

Both repository URIs must be returned.

## 4. Deploy

Set the real password only in the instructor shell. Do not put it in this
repository or command history.

```bash
export AWS_REGION=eu-west-2
export EKS_CLUSTER=build-at-scale
read -s -p "Workshop password: " WORKSHOP_PASSWORD
export WORKSHOP_PASSWORD
echo
./scripts/deploy.sh build-at-scale
```

The deploy script builds and pushes both application images for
`linux/amd64`, deploys dependencies in order, waits for all rollouts, and
prints:

```text
Public load balancer: http://<aws-load-balancer-hostname>
```

## 5. Status and public hostname

```bash
./scripts/status.sh build-at-scale
kubectl -n build-at-scale get service frontend
kubectl -n build-at-scale get service frontend \
  -o jsonpath='{.status.loadBalancer.ingress[0].hostname}{"\n"}'
```

## 6. Automated verification

```bash
./scripts/verify-deployment.sh build-at-scale
```

Because `WORKSHOP_PASSWORD` remains exported in the instructor shell, this
also verifies authenticated HTTP access without printing the password.

## Failure diagnostics

```bash
./scripts/diagnose.sh build-at-scale
```

This prints pods, Services, PVCs, recent events, and bounded logs for
chat-service, Kafka, and PostgreSQL. It does not read Kubernetes Secrets.

## Safe retry

The deploy command is designed to be rerun:

```bash
./scripts/deploy.sh build-at-scale
```

On every retry it:

- reuses the existing database credentials;
- updates only the workshop password;
- reapplies StatefulSets, Services, and Deployments;
- deletes and recreates only the `kafka-setup` Job;
- waits for each dependency and rollout.

The PostgreSQL and Kafka PVCs are retained across Deployment, Pod, and Job
recreation. Do not delete the namespace, StatefulSets, PVCs, or persistent
volumes during a retry. Do not run `kubectl delete -f k8s/`.

The frontend Service is `type: LoadBalancer` on port 80. Its assigned AWS
hostname is sufficient for the first HTTP acceptance test; DNS and TLS are
separate later steps.
