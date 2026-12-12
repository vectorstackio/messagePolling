import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib/core'
import * as ec2 from 'aws-cdk-lib/aws-ec2'
import { Repository } from 'aws-cdk-lib/aws-ecr'
import { ManagedPolicy, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import type { Construct } from 'constructs'

export class DevComputeStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props)

    const vpc = new ec2.Vpc(this, 'DevVpc', {
      availabilityZones: ['eu-west-2a'],
      natGateways: 0,
      subnetConfiguration: [
        { name: 'Public', subnetType: ec2.SubnetType.PUBLIC, cidrMask: 24 },
      ],
    })

    const securityGroup = new ec2.SecurityGroup(this, 'DevHostSecurityGroup', {
      vpc,
      description: 'Messaging dev host with outbound access for SSM and ECR',
    })

    const role = new Role(this, 'DevHostRole', {
      assumedBy: new ServicePrincipal('ec2.amazonaws.com'),
      managedPolicies: [
        ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
      ],
    })

    const repository = Repository.fromRepositoryName(
      this,
      'MessagingApiRepository',
      'messaging-api-dev'
    )
    repository.grantPull(role)

    const instance = new ec2.Instance(this, 'DevHost', {
      instanceName: 'messaging-dev-k3s',
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroup,
      role,
      instanceType: new ec2.InstanceType('t3.medium'),
      machineImage: ec2.MachineImage.genericLinux({
        'eu-west-2': 'ami-0df847fc3a957d8a3',
      }),
      associatePublicIpAddress: true,
      creditSpecification: ec2.CpuCredits.STANDARD,
      httpTokens: ec2.HttpTokens.REQUIRED,
      blockDevices: [
        {
          deviceName: '/dev/sda1',
          volume: ec2.BlockDeviceVolume.ebs(30, {
            encrypted: true,
            volumeType: ec2.EbsDeviceVolumeType.GP3,
            deleteOnTermination: true,
          }),
        },
      ],
    })

    new CfnOutput(this, 'InstanceId', {
      value: instance.instanceId,
    })
  }
}
