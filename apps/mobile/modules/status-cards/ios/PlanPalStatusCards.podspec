Pod::Spec.new do |s|
  s.name             = 'PlanPalStatusCards'
  s.version          = '1.0.0'
  s.summary          = 'Plan Pal local status surfaces'
  s.description      = 'App-side ActivityKit bridge for locally started status cards.'
  s.license          = { :type => 'UNLICENSED' }
  s.author           = 'Plan Pal'
  s.homepage         = 'https://planpal.app'
  s.source           = { :path => '.' }
  s.platform         = :ios, '16.2'
  s.swift_version    = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files     = '*.swift'
end
