Pod::Spec.new do |s|
  s.name           = 'QuadraReceiptVision'
  s.version        = '1.0.0'
  s.summary        = 'On-device receipt text recognition for Quadra'
  s.license        = { :type => 'MIT', :file => '../../../LICENSE' }
  s.author         = 'Quadra'
  s.homepage       = 'https://github.com/viganogabriele/personal-finance-manager'
  s.source         = { :git => 'https://github.com/viganogabriele/personal-finance-manager.git' }
  s.platform       = :ios, '16.4'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'ImageIO', 'Vision'
  s.source_files   = '*.swift'
end
