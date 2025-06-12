//
//  AccountDetailViewController.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 23/06/2025.
//

import UIKit

//This is a delegate protocol that notifies when account changes occur
protocol AccountDetailViewControllerDelegate: AnyObject {
    func didUpdateAccount()
    func didDeleteAccount()
}


//This ViewController displays detailed information for when an account is selected on the Home Page
class AccountDetailViewController: UIViewController {
    
    //Outlets displaying name and balance
    @IBOutlet weak var nameLabel: UILabel!
    @IBOutlet weak var balanceLabel: UILabel!
    
    //The account that I intend to display and its index in the shared account list
    var account: Account?
    weak var delegate: AccountDetailViewControllerDelegate?
    
    
    override func viewDidLoad() {
        super.viewDidLoad()
        //This specifically sets the initial account details whenever the view loads before being updated with info
        updateUI()
    }
    
    //This then updates the UILabels with the more current information
    func updateUI() {
        guard let account = account else { return }
        nameLabel.text = account.name
        balanceLabel.text = "Balance: Kshs \(account.balance)"
    }
    
    
    //This handles the deposit action when a user deposits funds
    @IBAction func depositTapped(_ sender: UIButton) {
        //It starts by showing an alert when the button is clicked. It prompts the user to input the amount to be deposited
        let alert = UIAlertController(title: "Deposit Money", message: "Enter the amount to deposit.", preferredStyle: .alert)
        alert.addTextField { textField in
            textField.placeholder = "Amount"
            textField.keyboardType = .decimalPad
        }
        
        //This enables the action when the button is tapped
        let depositAction = UIAlertAction(title: "Deposit", style: .default) { _ in
            if let amountText = alert.textFields?.first?.text,
               let amount = Double(amountText), amount > 0,
               let currentAccount = self.account,
               let index = AccountDataManager.shared.accounts.firstIndex(where: { $0.name == currentAccount.name && $0.balance == currentAccount.balance }) {
                
                AccountDataManager.shared.deposit(to: index, amount: amount)
                self.account = AccountDataManager.shared.accounts[index]
                self.updateUI()
                self.delegate?.didUpdateAccount()
            } else {
                self.showAlert(message: "Please enter a valid amount.")
            }
        }
        
        alert.addAction(depositAction)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        present(alert, animated: true)
    }
    
    
    //Handles the withdraw function when a user deposits funds
    @IBAction func withdrawTapped(_ sender: UIButton) {
        //The user is prompted to input the specific amount for withdrawal after clicking the button.
        let alert = UIAlertController(title: "Withdraw Money", message: "Enter the amount to withdraw.", preferredStyle: .alert)
        alert.addTextField { textField in
            textField.placeholder = "Amount"
            textField.keyboardType = .decimalPad
        }
        //Similar to the deposit button, this enables the action when the button is tapped
        let withdrawAction = UIAlertAction(title: "Withdraw", style: .default) { _ in
            if let amountText = alert.textFields?.first?.text,
               let amount = Double(amountText), amount > 0,
               let currentAccount = self.account,
               let index = AccountDataManager.shared.accounts.firstIndex(where: { $0.name == currentAccount.name && $0.balance == currentAccount.balance }) {
                
                if amount > self.account!.balance {
                    self.showAlert(message: "Insufficient funds.")
                    return
                }
                
                AccountDataManager.shared.withdraw(from: index, amount: amount)
                self.account = AccountDataManager.shared.accounts[index]
                self.updateUI()
                self.delegate?.didUpdateAccount()
            } else {
                self.showAlert(message: "Please enter a valid amount.")
            }
        }
        
        alert.addAction(withdrawAction)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        present(alert, animated: true)
        
    }
    
    //Handles the lock savings button
    @IBAction func lockSavingsTapped(_ sender: UIButton) {
        showAlert(message: "Your savings have been locked for the set period.")
    }
    
    //Handles account deletion
    @IBAction func deleteTapped(_ sender: UIButton) {
        print("Delete button tapped")

        guard let accountToDelete = account else { return }
        
        if let index = AccountDataManager.shared.accounts.firstIndex(where: { $0.name == accountToDelete.name && $0.balance == accountToDelete.balance }) {
            AccountDataManager.shared.deleteAccount(at: index)
            delegate?.didDeleteAccount()
            navigationController?.popViewController(animated: true)
        
        }
    }
    //Utility function that shows simple alerts with a message
    private func showAlert(message: String) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}
