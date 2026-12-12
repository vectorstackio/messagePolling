import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib/core'
import { Repository, TagMutability } from 'aws-cdk-lib/aws-ecr'
import type { Construct } from 'constructs'

export class InfraStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props)

    const repository = new Repository(this, 'MessagingApiRepository', {
      repositoryName: 'messaging-api-dev',
      imageTagMutability: TagMutability.IMMUTABLE,
      imageScanOnPush: true,
      removalPolicy: RemovalPolicy.RETAIN,
    })

    new CfnOutput(this, 'RepositoryUri', {
      value: repository.repositoryUri,
    })
  }
}
