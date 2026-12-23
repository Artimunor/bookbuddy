Pod::Spec.new do |s|
  s.name             = 'PlanNearbyTripSession'
  s.version          = '1.0.0'
  s.summary          = 'Plan Nearby trip sharing session'
  s.description      = 'Keeps the app in use, with the system location indicator, while a trip is shared.'
  s.license          = { :type => 'UNLICENSED' }
  s.author           = 'Plan Nearby'
  s.homepage         = 'https://plannearby.com'
  s.source           = { :path => '.' }
  s.platform         = :ios, '16.2'
  s.swift_version    = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files     = '*.swift'
end
