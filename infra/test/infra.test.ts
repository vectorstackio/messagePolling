import { Template } from 'aws-cdk-lib/assertions'
import { App } from 'aws-cdk-lib/core'
import { InfraStack } from '../lib/infra-stack'

test('creates a retained ECR repository with immutable tags and scan-on-push', () => {
  const stack = new InfraStack(new App(), 'TestRegistry', {})
  const template = Template.fromStack(stack)

  template.resourceCountIs('AWS::ECR::Repository', 1)
  template.hasResource('AWS::ECR::Repository', {
    Properties: {
      RepositoryName: 'messaging-api-dev',
      ImageTagMutability: 'IMMUTABLE',
      ImageScanningConfiguration: { ScanOnPush: true },
    },
    DeletionPolicy: 'Retain',
    UpdateReplacePolicy: 'Retain',
  })
  template.hasOutput('RepositoryUri', {})
})
